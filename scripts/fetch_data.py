import math
import re
import unicodedata
from typing import List, Tuple, Dict, Optional, Set
import gspread
from google.oauth2.service_account import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaIoBaseDownload
from PIL import Image, ImageOps
import io
import os
import json
import shutil
from pathlib import Path
import hashlib
from datetime import date, datetime, timedelta
from urllib.parse import parse_qs, unquote, unquote_plus, urljoin, urlsplit
import requests
import time

# Persisted between CI runs by actions/cache, so each build only fetches what's new
CACHE_DIR = Path('.cache')
IMAGE_CACHE_DIR = CACHE_DIR / 'images'
COORDINATES_CACHE_PATH = CACHE_DIR / 'coordinates.json'
COUNTRIES_CACHE_PATH = CACHE_DIR / 'countries.json'
PHOTO_DATES_CACHE_PATH = CACHE_DIR / 'photo_dates.json'
MAP_LINKS_CACHE_PATH = CACHE_DIR / 'map_links.json'
ADDRESSES_CACHE_PATH = CACHE_DIR / 'addresses.json'

USER_AGENT = 'IsasMatchaTierList/1.0'

# Longest edge of published photos; enough for the largest (600px tall) view on 2x screens
MAX_IMAGE_SIZE = 1600
# Longest edge of the tier list thumbnails, which show about 110px wide; enough for 3x screens
THUMB_SIZE = 480

VALID_TIERS = {'S', 'A', 'B', 'C', 'D', 'F'}

# The sheet's columns, by exact header text. Renaming a form question renames its column, so
# check for them all: without the required ones no review can be read
REQUIRED_COLUMNS = ['Place Name', 'Tier Rating']
OPTIONAL_COLUMNS = [
    'Timestamp',
    'Add a plus (e.g., B+)',
    'What did you order?',
    'Notes',
    'Upload a picture!',
    'Lat/Long from Google Maps',
    'Address (copied from Google Maps)',
    'When did you go?',
]

# Fields that are almost never empty, so a sudden run of empty ones means a renamed column
USUALLY_FILLED = {'ordered': 'What did you order?', 'notes': 'Notes', 'imagePath': 'Upload a picture!'}

# Neighborhoods and suburbs to file under their metro area in the site's city filter
METRO_AREAS = {
    'Brooklyn, NY': 'New York',
    'Long Island City, NY': 'New York',
    'Astoria, NY': 'New York',
    'Flushing, NY': 'New York',
    'Bronx, NY': 'New York',
    'Jamaica Plain, MA': 'Boston',
    'Bellevue, WA': 'Seattle',
    'Redmond, WA': 'Seattle',
    'Edgewood, PA': 'Pittsburgh',
}

def metro_area(city: str, state: str) -> str:
    """
    The metro area a US city is filed under, or the city itself. By state too, since there's also a
    Bellevue next to Pittsburgh
    """
    return METRO_AREAS.get(f"{city}, {state}", city)

# US states filed under one name in the city filter, whatever the city
STATE_AREAS = {
    'HI': 'Hawaii',
}

# Two reviews with matching names this close are visits to one place. Two spellings of one address can
# be looked up 40 m apart, and next-door cafés are kept apart by their names
SAME_PLACE_METERS = 150
# Reviews that were kept apart but might be one place, listed in the run summary: matching names
# within the first distance, or different names within the second
NEAR_MISS_METERS = 2000
NEXT_DOOR_METERS = 25

# What an earlier visit keeps in places.json; the place itself has the location
VISIT_FIELDS = ['id', 'name', 'tier', 'ordered', 'notes', 'imagePath', 'thumbPath', 'imageWidth', 'imageHeight',
                'reviewed', 'visited', 'visitedFrom']
PHOTO_FIELDS = ['imagePath', 'thumbPath', 'imageWidth', 'imageHeight']
LOCATION_FIELDS = ['lat', 'lng', 'address', 'city']

# Isa's reviews start in 2024, so an entered date before this is a typo such as 2006 for 2026
EARLIEST_ENTERED_DATE = '2015-01-01'

def get_field(record: Dict, column: str) -> str:
    """
    Read a sheet cell as a stripped string (gspread returns numbers for numeric-looking cells)
    """
    return str(record.get(column, '')).strip()

def get_safe_filename(name: str, file_id: str) -> str:
    """
    Create a safe filename from the place name and file ID
    """
    # Clean the name to be filesystem-safe
    safe_name = re.sub(r'[^a-zA-Z0-9]', '-', name.lower())
    # Partial hash for uniqueness; no date, so the name stays stable and browsers can cache it
    file_hash = hashlib.md5(file_id.encode()).hexdigest()[:6]
    return f"{safe_name}-{file_hash}.jpg"

def extract_file_id(url: str) -> Optional[str]:
    """
    Extract Google Drive file ID from various URL formats
    Returns None if no valid file ID is found
    """
    if not url or not isinstance(url, str):
        return None
        
    url = url.strip()
    
    # If it's already just a file ID (no slashes or spaces), return it
    if len(url) > 25 and '/' not in url and ' ' not in url:
        return url
        
    # Common Google Drive URL patterns
    patterns = [
        r'/d/([a-zA-Z0-9_-]{25,})',  # /d/{fileId}/
        r'id=([a-zA-Z0-9_-]{25,})',  # id={fileId}
        r'/file/d/([a-zA-Z0-9_-]{25,})',  # /file/d/{fileId}
        r'drive\.google\.com/open\?id=([a-zA-Z0-9_-]{25,})'  # open?id={fileId}
    ]
    
    for pattern in patterns:
        match = re.search(pattern, url)
        if match:
            return match.group(1)
    
    return None

def resize_image(source, dest: Path, max_size: int = MAX_IMAGE_SIZE, quality: int = 82) -> Tuple[int, int]:
    """
    Shrink a full-size phone photo to a web-friendly JPEG, or a WebP when dest ends in .webp, returning
    its new (width, height). Re-encoding also drops the photo's metadata, such as where it was taken
    """
    with Image.open(source) as img:
        # Phone photos store their rotation in EXIF, which re-encoding drops, so apply it first
        img = ImageOps.exif_transpose(img)
        img.thumbnail((max_size, max_size))
        img = img.convert('RGB')
        if dest.suffix == '.webp':
            img.save(dest, 'WEBP', quality=quality, method=6)
        else:
            img.save(dest, 'JPEG', quality=quality, optimize=True, progressive=True)
        return img.size

def describe_drive_error(error: Exception, file_id: str) -> str:
    """
    A Drive error for the run log, without the photo's file ID: the log is public, and Google's own
    wording includes the link to the original photo
    """
    return str(error).replace(file_id, '[photo]')

def download_and_save_image(service, file_id: str, place_name: str) -> Optional[Dict]:
    """
    Download image from Google Drive, resize it, and save it and a thumbnail to the repository
    Returns the image fields for places.json, or None if download fails
    """
    if not file_id or file_id.strip() == '':
        print(f"No image ID provided for {place_name}")
        return None

    try:
        # Create images directory if it doesn't exist
        images_dir = Path('public/images')
        images_dir.mkdir(parents=True, exist_ok=True)

        # Generate safe filename
        filename = get_safe_filename(place_name, file_id)
        file_path = images_dir / filename

        # Reuse the resized image from an earlier build if we have it (the size is in the
        # name so changing MAX_IMAGE_SIZE doesn't reuse stale images)
        cached_path = IMAGE_CACHE_DIR / f"{file_id}-{MAX_IMAGE_SIZE}.jpg"
        if cached_path.exists():
            print(f"Using cached image for {place_name}")
        else:
            request = service.files().get_media(fileId=file_id)
            fh = io.BytesIO()
            downloader = MediaIoBaseDownload(fh, request)

            done = False
            while not done:
                status, done = downloader.next_chunk()
                if status:
                    print(f"Downloading {filename}: {int(status.progress() * 100)}%")

            fh.seek(0)
            IMAGE_CACHE_DIR.mkdir(parents=True, exist_ok=True)
            resize_image(fh, cached_path)

        shutil.copyfile(cached_path, file_path)
        with Image.open(cached_path) as img:
            width, height = img.size

        # Made from the cached photo each run, since that's quick and needs no download. WebP is about a
        # third smaller than JPEG at the same quality
        thumb_filename = filename.replace('.jpg', '-thumb.webp')
        resize_image(cached_path, images_dir / thumb_filename, THUMB_SIZE, quality=78)

        return {
            'imagePath': f"images/{filename}",
            'thumbPath': f"images/{thumb_filename}",
            'imageWidth': width,
            'imageHeight': height,
        }

    except Exception as e:
        print(f"Error downloading image for {place_name}: {describe_drive_error(e, file_id)}")
        return None

def parse_coordinates(coord_string: str) -> Optional[Tuple[float, float]]:
    """
    Parse coordinates from various Google Maps formats.
    Returns tuple of (latitude, longitude) or None if parsing fails
    """
    if not isinstance(coord_string, str) or not coord_string.strip():
        return None
    
    # Remove any extra whitespace
    coord_string = coord_string.strip()
    
    try:
        # Case 1: Simple decimal numbers (37.7749, -122.4194)
        if ',' in coord_string:
            try:
                lat, lng = map(float, coord_string.split(','))
                return lat, lng
            except ValueError:
                pass

        # Case 2: Degrees, minutes, seconds (37°46'29.7"N 122°25'09.9"W). Checked before
        # case 3, whose pattern would also match the degrees and minutes and misread them
        dms_pattern = r'''
            (\d+)°                   # Degrees
            (\d+)'                   # Minutes
            (\d+\.?\d*)"?           # Seconds
            \s*([NS])               # N/S
            \s*
            (\d+)°                   # Degrees
            (\d+)'                   # Minutes
            (\d+\.?\d*)"?           # Seconds
            \s*([WE])               # W/E
        '''
        match = re.search(dms_pattern, coord_string, re.VERBOSE)
        if match:
            lat_d, lat_m, lat_s, ns, lng_d, lng_m, lng_s, ew = match.groups()
            lat = float(lat_d) + float(lat_m)/60 + float(lat_s)/3600
            lng = float(lng_d) + float(lng_m)/60 + float(lng_s)/3600
            lat *= -1 if ns == 'S' else 1
            lng *= -1 if ew == 'W' else 1
            return lat, lng

        # Case 3: Decimal degrees with directions (37.7749° N, 122.4194° W)
        decimal_pattern = r'(-?\d+\.?\d*)\s*°?\s*([NS])?[\s,]*(-?\d+\.?\d*)\s*°?\s*([WE])?'
        match = re.search(decimal_pattern, coord_string)
        if match:
            lat, ns, lng, ew = match.groups()
            lat = float(lat) * (-1 if ns == 'S' else 1)
            lng = float(lng) * (-1 if ew == 'W' else 1)
            return lat, lng
    except:
        return None
    
    return None

def strip_unit(address: str) -> str:
    """
    Remove suite/unit/floor/building parts (e.g. "Suite 103", "Ste B175", "Bldg 3", "#2") that
    Nominatim often can't match. "Ste" can also be Sainte, so it needs a number or a lone letter after it
    """
    return re.sub(
        r'\s*,?\s*(?:(?:\b(?:suite|unit|apt|floor)\b\.?\s*#?|#)\s*[\w-]+'
        r'|\b(?:ste|bldg)\b\.?\s*#?\s*(?=[a-z]*\d|[a-z]\s*(?:,|$))[\w-]+)',
        '',
        address,
        flags=re.IGNORECASE
    )

def drop_us_city(address: str) -> str:
    """
    Remove the city from a US address ("101 Edgewood Ave, Pittsburgh, PA 15218" becomes
    "101 Edgewood Ave, PA 15218"). Google Maps writes the postal city, which in places like
    Pittsburgh's suburbs isn't the borough OpenStreetMap files the building under; the ZIP is enough
    """
    parts = [part.strip() for part in address.split(',')]
    if len(parts) >= 3 and re.fullmatch(r'[A-Z]{2} \d{5}(-\d{4})?', parts[-1]):
        return ', '.join(parts[:-2] + parts[-1:])
    return address

def ask_nominatim(endpoint: str, params: Dict):
    """
    Ask OpenStreetMap's geocoder, within its usage policy: a request a second at most, with a User-Agent
    """
    time.sleep(1.2)
    response = requests.get(
        f'https://nominatim.openstreetmap.org/{endpoint}',
        params={**params, 'format': 'json'},
        headers={'User-Agent': USER_AGENT},
        timeout=30
    )
    response.raise_for_status()
    return response.json()

def geocode_address(address: str, cache: Dict) -> Optional[Tuple[float, float]]:
    """
    Geocode an address using Nominatim, with caching
    """
    print(f"Geocoding address: {address}")
    if address in cache:
        return cache[address]['lat'], cache[address]['lng']

    # If the full address finds nothing, retry without the suite/unit, then without the city
    queries = [address]
    for query in (strip_unit(address), drop_us_city(strip_unit(address))):
        if query not in queries:
            queries.append(query)

    for query in queries:
        try:
            data = ask_nominatim('search', {'q': query, 'limit': 1})
            if data:
                lat = float(data[0]['lat'])
                lng = float(data[0]['lon'])
                cache[address] = {'lat': lat, 'lng': lng}
                return lat, lng
            else:
                print(f"No results found for address: {query}")
        except Exception as e:
            print(f"Geocoding error for {query}: {str(e)}")

    return None

def load_cache(path: Path) -> Dict:
    """
    Load a JSON cache from file
    """
    if path.exists():
        try:
            with path.open('r', encoding='utf-8') as f:
                return json.load(f)
        except:
            pass
    return {}

def save_cache(path: Path, cache: Dict):
    """
    Save a JSON cache to file
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('w', encoding='utf-8') as f:
        json.dump(cache, f, indent=2, ensure_ascii=False)

def parse_city(address: str) -> Optional[str]:
    """
    Read the city from a Google Maps address, e.g. 'Pittsburgh' from
    '4709 Liberty Ave, Pittsburgh, PA 15224' or 'Stockholm' from 'Sturegatan 8, 114 35 Stockholm, Sweden'
    """
    parts = [p.strip() for p in address.split(',')]
    if len(parts) < 2:
        return None

    if us := re.fullmatch(r'([A-Z]{2}) \d{5}(-\d{4})?', parts[-1]):
        # US: "..., City, ST 12345"
        if us.group(1) in STATE_AREAS:
            return STATE_AREAS[us.group(1)]
        city = metro_area(parts[-2], us.group(1))
    elif parts[0] == 'Japan':
        # Japan, largest unit first: "Japan, 〒104-0061 Tokyo, Chuo City, ..."
        city = re.sub(r'^〒[\d-]+\s*', '', parts[1])
    elif parts[-1] == 'Japan' and (match := re.fullmatch(r'(\D+) [\d-]+', parts[-2])):
        # Japan as the Maps app writes it: "..., Chuo City, Tokyo 103-0027, Japan"
        city = match.group(1)
    else:
        # Most of Europe: "..., 114 35 Stockholm, Sweden", or without the country in the Maps app. Drops the
        # letters of "1012 AB Amsterdam" and "27100 Pavia PV". The first part is a street, so it isn't read
        postcode_city = r'[\d -]*\d\s+(?:[A-Z]{2}\s+)?(\D+?)(?:\s+[A-Z]{2})?'
        matches = [re.fullmatch(postcode_city, part) for part in reversed(parts[1:][-2:])]
        city = next((match.group(1) for match in matches if match), None)

    return city or None

# Street words as Google Maps shortens them, for addresses looked up from a pin
STREET_ABBREVIATIONS = {
    'Avenue': 'Ave', 'Boulevard': 'Blvd', 'Circle': 'Cir', 'Court': 'Ct', 'Drive': 'Dr', 'Highway': 'Hwy', 'Lane': 'Ln',
    'Parkway': 'Pkwy', 'Place': 'Pl', 'Road': 'Rd', 'Square': 'Sq', 'Street': 'St',
}
DIRECTION_ABBREVIATIONS = {
    'North': 'N', 'South': 'S', 'East': 'E', 'West': 'W',
    'Northeast': 'NE', 'Northwest': 'NW', 'Southeast': 'SE', 'Southwest': 'SW',
}
# Country codes where the postcode goes before the city, and where the house number goes before the street
POSTCODE_FIRST = {'at', 'be', 'ch', 'cz', 'de', 'dk', 'ee', 'es', 'fi', 'fr', 'gr', 'hr', 'hu', 'is', 'it', 'lt', 'lu',
                  'nl', 'no', 'pl', 'pt', 'se', 'si', 'sk'}
NUMBER_FIRST = {'us', 'ca', 'gb', 'ie', 'au', 'nz', 'fr', 'lu', 'sg', 'my', 'in', 'ph', 'za'}

def shorten_street(road: str) -> str:
    """
    Write a US street the way Google Maps does: "South Highland Avenue" becomes "S Highland Ave"
    """
    words = road.split()
    ending = [DIRECTION_ABBREVIATIONS[words.pop()]] if len(words) > 2 and words[-1] in DIRECTION_ABBREVIATIONS else []
    if len(words) > 1:
        words[-1] = STREET_ABBREVIATIONS.get(words[-1], words[-1])
    if len(words) > 2:
        words[0] = DIRECTION_ABBREVIATIONS.get(words[0], words[0])
    return ' '.join(words + ending)

def format_address(parts: Dict, exact: bool = True) -> str:
    """
    Write the address Nominatim gives for a point the way Google Maps would, such as "578 Driggs Ave,
    Brooklyn, NY 11211", so parse_city can read it. Without exact, it leaves out the house number
    """
    country_code = parts.get('country_code', '')
    country = parts.get('country', '')
    postcode = parts.get('postcode', '')
    city = next((parts[key] for key in ('city', 'town', 'village', 'hamlet', 'municipality') if parts.get(key)), '')
    road = parts.get('road', '')
    number = parts.get('house_number', '') if exact and road else ''

    if country_code == 'jp':
        # Japan addresses go by neighborhood, not street. Tokyo has no "province" in OpenStreetMap
        area = 'Tokyo' if parts.get('ISO3166-2-lvl4') == 'JP-13' else parts.get('province', '').replace(' Prefecture', '')
        lines = [parts.get('neighbourhood') or parts.get('quarter'), city if city != area else '', f"{area} {postcode}", country]
    elif country_code in ('us', 'ca'):
        # Google Maps names the parts of a big city that METRO_AREAS knows, such as Brooklyn
        parts_of_city = (parts.get(key) for key in ('quarter', 'suburb', 'borough'))
        state = parts.get('ISO3166-2-lvl4', '').split('-')[-1]
        city = next((part for part in parts_of_city if part and part != city and metro_area(part, state) == city), city)
        lines = [f"{number} {shorten_street(road)}", city, f"{state} {postcode}", country if country_code == 'ca' else '']
    else:
        street = f"{number} {road}" if country_code in NUMBER_FIRST else f"{road} {number}"
        city = city.replace('Greater London', 'London')
        lines = [street, f"{postcode} {city}" if country_code in POSTCODE_FIRST else f"{city} {postcode}", country]

    return ', '.join(line.strip() for line in lines if line and line.strip())

def lookup_address(lat: float, lng: float, cache: Dict, exact: bool = True) -> str:
    """
    Find the address at a point with Nominatim, or '' if it can't. The cache keeps the parts as
    Nominatim gives them, so a change to format_address needs no new lookups
    """
    key = f"{lat:.5f},{lng:.5f}"
    if key not in cache:
        try:
            found = ask_nominatim('reverse', {'lat': lat, 'lon': lng, 'zoom': 18, 'addressdetails': 1, 'accept-language': 'en'})
            cache[key] = found.get('address', {})
        except Exception as e:
            print(f"Address lookup error for {key}: {str(e)}")
            return ''
    return format_address(cache[key], exact)

def lookup_country(lat: float, lng: float, cache: Dict) -> Optional[str]:
    """
    Name the country at a point with Nominatim, for places whose address doesn't give a city
    """
    key = f"{lat:.3f},{lng:.3f}"
    if key in cache:
        return cache[key]

    try:
        found = ask_nominatim('reverse', {'lat': lat, 'lon': lng, 'zoom': 3, 'accept-language': 'en'})
        country = found.get('address', {}).get('country')
    except Exception as e:
        print(f"Country lookup error for {key}: {str(e)}")
        return None

    cache[key] = country
    return country

def split_link(text: str) -> Tuple[Optional[str], str]:
    """
    Separate the link in a cell from the text around it, since phones paste "Check out Kijitora!
    https://maps.app.goo.gl/abc". Without a link, the link is None
    """
    match = re.search(r'(?:https?://|\b(?:maps\.app\.)?goo\.gl/|\b(?:www\.|maps\.)?google\.[a-z.]+/)\S+', text, re.IGNORECASE)
    if not match:
        return None, text
    link = match.group().rstrip('.,;:!?)\'">]')
    if '://' not in link:
        link = 'https://' + link
    around = [line.strip() for line in text.replace(match.group(), '\n').splitlines()]
    return link, ', '.join(line for line in around if line)

def is_maps_url(url: str) -> bool:
    """
    Whether a link can be Google Maps, checked before every request so a cell can't send us anywhere
    else. Not other Google sites, such as Drive and Photos: those links are private
    """
    parts = urlsplit(url)
    return parts.scheme in ('http', 'https') and bool(re.fullmatch(
        r'(?:maps\.app\.)?goo\.gl|(?:(?:www|maps|consent)\.)?google\.(?:com|(?:com?\.)?[a-z]{2})', parts.hostname or ''))

def read_maps_url(url: str) -> Dict:
    """
    What a full Google Maps URL says about where a place is, most exact first: its 'pin', the 'text'
    it searches for (usually "Name, address"), or the 'view', where the map was centered. Empty for a
    short link, which has to be followed first
    """
    parts = urlsplit(url)
    path = unquote(parts.path)

    # The pin is !3d<lat>!4d<lng>. When there are several, the last one is the place
    pins = re.findall(r'!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)', unquote(url))
    if pins:
        lat, lng = pins[-1]
        return {'pin': (float(lat), float(lng))}

    params = parse_qs(parts.query)
    text = next((params[key][0] for key in ('q', 'query') if key in params), '')
    if not text and (named := re.search(r'/maps/(?:place|search)/([^/@]+)', parts.path)):
        text = unquote_plus(named.group(1))
    if point := re.fullmatch(r'\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*', text):
        return {'pin': (float(point.group(1)), float(point.group(2)))}

    spot = {'text': text} if text else {}
    # The middle of the map is only near the place when it's zoomed in to its street ("17z") or in Street
    # View ("3a"), and says nothing about it in directions or search results
    view = re.search(r'/@(-?\d+\.\d+),(-?\d+\.\d+),(?:(\d+(?:\.\d+)?)z|3a)', path)
    if view and not re.search(r'/(?:dir|search)/', path) and float(view.group(3) or 99) >= 16:
        spot['view'] = (float(view.group(1)), float(view.group(2)))
    return spot

def follow_maps_link(link: str, cache: Dict) -> Dict:
    """
    Follow a Google Maps link until the URL says where the place is, and return what read_maps_url
    finds there. Only the redirects are read, never the pages. Empty if the link can't be read
    """
    try:
        if not is_maps_url(link):
            print("Not a Google Maps link")
            return {}
        url = cache.get(link, link)
        for _ in range(6):
            if not is_maps_url(url):
                break
            parts = urlsplit(url)
            if parts.hostname.startswith('consent.google.'):
                # In Europe, Google asks about cookies first, with the real link in "continue"
                url = parse_qs(parts.query).get('continue', [''])[0]
                continue
            if spot := read_maps_url(url):
                if url != link:
                    cache[link] = url
                return spot
            with requests.get(url, headers={'User-Agent': USER_AGENT}, allow_redirects=False, stream=True, timeout=5) as response:
                redirect = response.headers.get('Location')
            if not redirect:
                break
            url = urljoin(url, redirect)
    except Exception as e:
        print(f"Error following {link}: {str(e)}")
        return {}
    print(f"No place found in {link}")
    return {}

def street_address(text: str, place_name: str) -> str:
    """
    The address in a link's text, or '' if it has no street address. Links from the Maps app say
    "Laghman Express, 6201 20th Ave, Brooklyn, NY 11204", or only the address if that's what was shared
    """
    parts = [part.strip() for part in text.split(',') if part.strip()]
    if parts and parts[-1] in ('USA', 'United States'):
        parts.pop()
    if len(parts) < 2:
        return ''

    rest = parts[1:]
    is_us = re.fullmatch(r'[A-Z]{2} \d{5}(-\d{4})?', parts[-1])
    # Where the street would be if the first part is a name; the last two are the city and the state or country
    numbered = [i for i, part in enumerate(rest[:-2]) if re.match(r'\d[\w-]*\s', part)]
    # A first part with a number in it can be the street ("75 5th Ave") or a name ("888 Bakery & Cafe"). In
    # "Av. de Ramón y Cajal, 54, 43005 Tarragona", the street's number is on its own
    is_name = names_match(parts[0], place_name) or numbered or not re.search(r'\d', parts[0])
    if is_name and len(rest) >= (3 if is_us else 2) and not re.fullmatch(r'\d+\w?', rest[0]):
        # Skips the rest of a name with a comma in it too
        parts = rest[numbered[0]:] if numbered else rest

    address = ', '.join(parts)
    return address if re.search(r'\d', address) else ''

def find_location(place_name: str, address_cell: str, lat_long_cell: str,
                  coordinates_cache: Dict, map_links_cache: Dict, addresses_cache: Dict) -> Dict:
    """
    Where a review is, from what Isa pasted in the two location columns: an address, coordinates, or
    a Google Maps link in either one. Returns the 'address' (never a link), the 'coordinates' or
    None, and whether there was an 'unread_link'
    """
    address_link, address = split_link(address_cell)
    lat_long_link, _ = split_link(lat_long_cell)
    if address_link:
        # The text around the link is usually only the name, but can be the address
        address = street_address(address, place_name) if parse_city(address) else ''

    unread_link = False
    coordinates = geocode_address(address, coordinates_cache) if address else None
    if coordinates:
        print(f"Using geocoded coordinates for {place_name} ({address}): {coordinates}")

    for link in filter(None, (address_link, lat_long_link)):
        if coordinates:
            break
        spot = follow_maps_link(link, map_links_cache)
        found = street_address(spot.get('text', ''), place_name)
        if 'pin' in spot:
            coordinates = spot['pin']
            address = address or lookup_address(*coordinates, addresses_cache)
        elif found and (coordinates := geocode_address(found, coordinates_cache)):
            address = address or found
        elif 'view' in spot:
            print("The link has no pin, so this is only where the map was centered")
            coordinates = spot['view']
            address = address or found or lookup_address(*coordinates, addresses_cache, exact=False)
        elif found:
            address = address or found
        else:
            unread_link = True
        if coordinates:
            print(f"Using the Google Maps link for {place_name} ({address}): {coordinates}")

    if not coordinates and not lat_long_link:
        coordinates = parse_coordinates(lat_long_cell)
        if coordinates:
            print(f"Using lat/long coordinates for {place_name}: {coordinates}")

    return {'address': address, 'coordinates': coordinates, 'unread_link': unread_link}

def parse_photo_date(value: str) -> Optional[str]:
    """
    Turn a photo's capture time as Drive reports it from EXIF ('2024:11:18 14:03:22', or ISO
    '2024-11-18T14:03:22Z') into an ISO date. Cameras record local time, so the date is the day
    it was taken where it was taken
    """
    match = re.match(r'(\d{4})[:-](\d{2})[:-](\d{2})', (value or '').strip())
    if not match:
        return None
    try:
        return datetime(*map(int, match.groups())).date().isoformat()
    except ValueError:
        # Cameras without a set clock write "0000:00:00"
        return None

def photo_taken_date(service, file_id: str, cache: Dict) -> Optional[str]:
    """
    Ask Drive when a photo was taken (from its EXIF), cached by file ID. Works for photos whose
    resized copy is cached too, since it reads Drive's metadata rather than the file
    """
    if file_id in cache:
        return cache[file_id]
    try:
        metadata = service.files().get(fileId=file_id, fields='imageMediaMetadata(time)').execute()
        taken = parse_photo_date(metadata.get('imageMediaMetadata', {}).get('time', ''))
    except Exception as e:
        print(f"Couldn't read when a photo was taken: {describe_drive_error(e, file_id)}")
        return None
    cache[file_id] = taken
    return taken

def parse_entered_date(value: str) -> Optional[str]:
    """
    Turn the form's "When did you go?" answer into an ISO date. The sheet shows dates like
    '10/5/2026', and someone typing into the sheet might write '2026-10-05' or '10/5/26'
    """
    value = (value or '').strip()
    for pattern in ('%m/%d/%Y', '%Y-%m-%d', '%m/%d/%y'):
        try:
            return datetime.strptime(value, pattern).date().isoformat()
        except ValueError:
            pass
    return None

def entered_date_problem(entered: str, photo_date: Optional[str], reviewed: Optional[str]) -> Optional[str]:
    """
    Why the date Isa entered must be a typo, or None if it could be right
    """
    # A day of slack for both: it can already be tomorrow where she is, by the form's clock or this one's.
    # Rows typed into the sheet have no submission date
    if reviewed and entered > (date.fromisoformat(reviewed) + timedelta(days=1)).isoformat():
        return 'is after the review was submitted'
    if entered > (datetime.now() + timedelta(days=1)).date().isoformat():
        return "hasn't happened yet"
    if photo_date and (not reviewed or photo_date <= reviewed) and entered != photo_date and entered[4:] == photo_date[4:]:
        return 'is the day the photo was taken, but in another year'
    if entered < EARLIEST_ENTERED_DATE:
        return 'is too long ago'
    return None

def visit_date(entered: Optional[str], photo_date: Optional[str], reviewed: Optional[str]) -> Tuple[Optional[str], str]:
    """
    The day Isa went and where that came from: the date she entered on the form ('entered'), else
    when the photo was taken ('photo'), else the day she submitted the review ('review'). Skips an
    entered date that must be a typo, and a photo date after the submission (a wrong camera clock)
    """
    if entered and not entered_date_problem(entered, photo_date, reviewed):
        return entered, 'entered'
    if photo_date and (not reviewed or photo_date <= reviewed):
        return photo_date, 'photo'
    return reviewed, 'review'

def describe_date_problem(row: int, name: str, typed: str, problem: str, visited: Optional[str], visited_from: str) -> str:
    """
    Say what's wrong with a date Isa entered, and which one the site shows instead
    """
    shown = 'no date'
    if visited:
        year, month, day = map(int, visited.split('-'))
        source = 'the photo was taken' if visited_from == 'photo' else 'the review was submitted'
        shown = f"{month}/{day}/{year}, when {source}"
    return f"Row {row} ({name}): '{typed}' in 'When did you go?' {problem}, so the site shows {shown}. Fix it in the sheet"

def describe_photo_date(photo_date: Optional[str], reviewed: Optional[str]) -> str:
    """
    One line for the run log about a review's photo date, so each receipt's date can be checked
    """
    if not photo_date:
        return 'no capture date in its metadata'
    if reviewed and photo_date > reviewed:
        return f'taken {photo_date}, after the review was submitted ({reviewed}), so that date is ignored'
    return f'taken {photo_date}'

def write_summary(heading: str, lines: List[str], intro: str = ''):
    """
    Add a list to the GitHub Actions run summary
    """
    summary_path = os.getenv('GITHUB_STEP_SUMMARY')
    if lines and summary_path:
        with open(summary_path, 'a', encoding='utf-8') as f:
            f.write(f"### {heading}\n\n")
            if intro:
                f.write(f"{intro}\n\n")
            f.write(''.join(f"- {line}\n" for line in lines) + '\n')

def report_undated_reviews(names: List[str]):
    """
    List reviews with no visit date but the submission date: no date entered on the form and no
    capture date in the photo. Not a warning: it's normal for photos that went through a
    messaging app or a screenshot, and filling in "When did you go?" in the sheet fixes it
    """
    write_summary('Reviews dated by when they were submitted', names,
                  "No date in \"When did you go?\" and no capture date in the photo. Fill in the sheet's \"When did you go?\" column to fix one.")

def parse_timestamp(value: str) -> Optional[str]:
    """
    Turn the form's Timestamp cell (e.g. '10/5/2026 14:03:22') into an ISO date
    """
    try:
        return datetime.strptime(value, '%m/%d/%Y %H:%M:%S').date().isoformat()
    except ValueError:
        return None

def parse_tier(tier_cell: str, plus_cell: str) -> Optional[str]:
    """
    Combine the tier and plus columns into a grade like 'A+'. Accepts 'A+' typed in the tier
    column too. None if the cell is blank or says "Same as before", for another visit that keeps the
    place's grade. The site only knows the six tiers, so anything else raises ValueError
    """
    tier = tier_cell.strip().upper()
    if not tier or tier.startswith('SAME'):
        return None
    is_plus = tier.endswith('+') or '+' in plus_cell
    tier = tier.rstrip('+')
    if tier not in VALID_TIERS:
        raise ValueError(f"Unknown tier rating '{tier}'")
    return tier + '+' if is_plus else tier

def name_words(name: str) -> List[str]:
    """
    A place's name as plain words, so spellings of one name match: "Dasher & Crank / Matcha Café" is
    dasher, and, crank, matcha, cafe
    """
    text = unicodedata.normalize('NFKD', name)
    text = ''.join(c for c in text if not unicodedata.combining(c)).lower()
    text = re.sub(r"['’‘`]", '', text).replace('&', ' and ')
    words = re.sub(r'[\W_]+', ' ', text).split()
    return words[1:] if len(words) > 1 and words[0] == 'the' else words

def shared_words(a: str, b: str) -> int:
    """
    How many words two names have in common before they differ
    """
    count = 0
    for word_a, word_b in zip(name_words(a), name_words(b)):
        if word_a != word_b:
            break
        count += 1
    return count

def names_match(a: str, b: str) -> bool:
    """
    Whether two names can be one place: the same name, or one with words added at the end, like
    "Starbucks" and "Starbucks (Walnut Street)". Different additions don't match, so parentheses
    are how Isa tells two locations apart: "Starbucks (Japan)" isn't "Starbucks (Walnut Street)"
    """
    shorter = min(len(name_words(a)), len(name_words(b)))
    return shorter > 0 and shared_words(a, b) == shorter

def is_on_map(place: List[Dict]) -> bool:
    """
    Whether any visit to a place has a location
    """
    return any(visit['lat'] is not None for visit in place)

def meters_between(a: List[Dict], b: List[Dict]) -> float:
    """
    The distance between two places, by their closest visits. Infinite if either isn't on the map
    """
    def distance(p, q):
        lat_p, lat_q = math.radians(p['lat']), math.radians(q['lat'])
        h = (math.sin((lat_q - lat_p) / 2) ** 2
             + math.cos(lat_p) * math.cos(lat_q) * math.sin(math.radians(q['lng'] - p['lng']) / 2) ** 2)
        return 2 * 6371000 * math.asin(math.sqrt(h))

    return min((distance(p, q) for p in a for q in b if p['lat'] is not None and q['lat'] is not None), default=math.inf)

def share_name(a: List[Dict], b: List[Dict]) -> bool:
    """
    Whether any visit to one place has a name that matches any visit to the other
    """
    return any(names_match(p['name'], q['name']) for p in a for q in b)

def closeness(row: Dict, place: List[Dict]) -> Tuple[bool, bool, int]:
    """
    How well a place with a matching name fits a review when distance can't tell: whether it has the
    same address, then the same city, then how much of the name is the same
    """
    return max((
        bool(row['address']) and row['address'] == visit['address'],
        bool(row['city']) and row['city'] == visit['city'],
        shared_words(row['name'], visit['name']),
    ) for visit in place)

def is_elsewhere(row: Dict, place: List[Dict]) -> bool:
    """
    Whether a review's address says it's another place when distance can't tell: it's in another city
    or has another street number than all of the place's addresses
    """
    def differs(visit):
        street_numbers = {number.group() for address in (row['address'], visit['address'])
                          if (number := re.search(r'\d+', address.split(',')[0]))}
        return len(street_numbers) > 1 or bool(row['city'] and visit['city'] and row['city'] != visit['city'])

    addressed = [visit for visit in place if visit['address']]
    return bool(row['address'] and addressed) and all(differs(visit) for visit in addressed)

def find_place(row: Dict, places: List[List[Dict]]) -> Optional[List[Dict]]:
    """
    The place a review is another visit to, from the places in the rows above it, or None if it's a
    new place. Raises ValueError if it has no grade and there's no place to take one from.

    Each row is matched only against the rows above it, so adding a review never moves an older one to
    another place. When both are on the map, distance decides. When one isn't, the name decides, but
    only if no other place fits as well: a wrong guess would change the grade of the wrong place
    """
    namesakes = [place for place in places if share_name([row], place)]
    near = [place for place in namesakes if meters_between([row], place) <= SAME_PLACE_METERS]
    if near:
        # The most alike name wins before the closest, since two locations can share a building
        return min(near, key=lambda place: (
            -max(shared_words(row['name'], visit['name']) for visit in place), meters_between([row], place)))

    best = max((closeness(row, place) for place in namesakes), default=None)
    fits = [place for place in namesakes if closeness(row, place) == best]
    if len(fits) == 1 and not is_elsewhere(row, fits[0]) and not (is_on_map([row]) and is_on_map(fits[0])):
        return fits[0]

    if row['tier'] is None:
        if len(fits) > 1 and not row['address']:
            raise ValueError(f"it has no tier, and {len(fits)} places have that name. Add the address to say which one")
        where = ' at that address' if row['address'] else ''
        raise ValueError(f"it has no tier, and there's no earlier review of {row['name']}{where} to take one from. Add a tier")
    return None

def find_duplicate(review: Dict, place: List[Dict]) -> Optional[Dict]:
    """
    A visit that's the same review sent twice: the same tier, order, and notes. Another visit can have
    all of those too ("Still good!"), so a different date makes it one, unless that's only the date it
    was sent
    """
    for visit in place:
        if any(review[field] != visit[field] for field in ('tier', 'ordered', 'notes')):
            continue
        if review['visited'] == visit['visited'] or (review['notes'] and 'review' in (review['visitedFrom'], visit['visitedFrom'])):
            return visit
    return None

def order_visits(visits: List[Dict]) -> List[Dict]:
    """
    Sort a place's visits by date, oldest first. One without any date counts as no older than those
    in the rows above it
    """
    dates = {}
    latest = ''
    for visit in sorted(visits, key=lambda visit: visit['id']):
        dates[visit['id']] = visit['visited'] or latest
        latest = max(latest, dates[visit['id']])
    return sorted(visits, key=lambda visit: (dates[visit['id']], visit['id']))

def build_place(visits: List[Dict]) -> Dict:
    """
    Combine a place's visits into its places.json entry: the latest visit, with the newest grade, photo,
    and location that any visit has. 'was' is the grade before it last changed, and 'earlier' has the
    other visits, newest first
    """
    if len(visits) == 1:
        return visits[0]

    *earlier, latest = order_visits(visits)
    newest_first = [latest, *reversed(earlier)]
    tiers = [visit['tier'] for visit in newest_first if visit['tier']]
    with_photo = next((visit for visit in newest_first if visit['imagePath']), latest)
    # A pin matters more than an address that wasn't found; max keeps the newest of equals
    located = max(newest_first, key=lambda visit: (visit['lat'] is not None, bool(visit['address'])))

    place = {
        **{field: value for field, value in latest.items() if field not in PHOTO_FIELDS},
        **{field: with_photo[field] for field in PHOTO_FIELDS if field in with_photo},
        **{field: located[field] for field in LOCATION_FIELDS},
        'tier': tiers[0],
    }
    if was := next((tier for tier in tiers if tier != tiers[0]), None):
        place['was'] = was
    place['earlier'] = [{field: visit.get(field) for field in VISIT_FIELDS} for visit in newest_first[1:]]
    return place

def describe_repeat_visits(places: List[List[Dict]]) -> List[str]:
    """
    Lines for the run summary on which rows became one place, and which were kept apart but might be one
    """
    def rows(place):
        return ', '.join(f"row {visit['id'] + 2}" for visit in place)

    lines = [f"{place[0]['name']}: {len(place)} visits ({rows(place)})" for place in places if len(place) > 1]
    for i, place in enumerate(places):
        for other in places[:i]:
            meters = meters_between(place, other)
            same_name = share_name(place, other)
            if meters <= (NEAR_MISS_METERS if same_name else NEXT_DOOR_METERS):
                fix = 'address' if same_name else 'name'
                lines.append(f"Kept {place[0]['name']} ({rows(place)}) apart from {other[0]['name']} ({rows(other)}), "
                             f"{meters:.0f} m away. If they're one place, give them the same {fix}")
    return lines

def check_columns(headers: List[str]) -> Tuple[List[str], List[str]]:
    """
    Return the (required, optional) columns missing from the sheet's header row
    """
    present = {header.strip() for header in headers}
    return (
        [column for column in REQUIRED_COLUMNS if column not in present],
        [column for column in OPTIONAL_COLUMNS if column not in present],
    )

def find_empty_fields(places: List[Dict]) -> List[str]:
    """
    Describe fields that are empty on most reviews, which usually means their column was renamed
    """
    if len(places) < 5:
        return []
    problems = []
    for field, column in USUALLY_FILLED.items():
        empty = sum(1 for place in places if not place.get(field))
        if empty / len(places) >= 0.8:
            problems.append(f"{empty} of {len(places)} reviews have no '{column}'. Was that form question renamed?")
    return problems

def report_warnings(title: str, heading: str, messages: List[str]):
    """
    Surface problems in the GitHub Actions UI and run summary, so they aren't buried in the log
    """
    # An annotation ends at a line break, and a pasted cell can have one
    messages = [' '.join(message.split()) for message in messages]
    for message in messages:
        print(f"::warning title={title}::{message}")
    write_summary(heading, messages)

def describe_missing_pin(row: int, name: str, address: str, unread_link: bool = False, namesakes: int = 0) -> str:
    """
    Say why a review has no pin, and what to fill in to give it one. namesakes is how many places on
    the map have its name: without an address, it could be another visit to any of them
    """
    if address:
        reason, fix = f"couldn't find '{address}'", "Fill in 'Lat/Long from Google Maps'"
    elif unread_link:
        reason, fix = "couldn't read the Google Maps link", 'Paste the address instead'
    else:
        reason, fix = 'it has no address', 'Add the address'
    if namesakes > 1 and not address:
        return f"Row {row} ({name}): {reason}, and {namesakes} places have that name. {fix} to say which one"
    return f"Row {row} ({name}): {reason}. {fix} to give it a pin"

def find_missing_pins(places: List[List[Dict]], unread_links: Set[int]) -> List[str]:
    """
    Describe the places that aren't on the map, by the row that's easiest to fix
    """
    messages = []
    for place in places:
        if is_on_map(place):
            continue
        visit = max(place, key=lambda visit: (bool(visit['address']), visit['id'] in unread_links))
        namesakes = sum(1 for other in places if is_on_map(other) and share_name(place, other))
        messages.append(describe_missing_pin(
            visit['id'] + 2, visit['name'], visit['address'], visit['id'] in unread_links, namesakes))
    return messages

def report_skipped_rows(errors: List[str]):
    report_warnings('Skipped a review', 'Reviews skipped (not on the site)', errors)

def fetch_and_process_data():
    """
    Fetch data from Google Sheets and process coordinates and images
    """
    # Load the geocoding caches
    coordinates_cache = load_cache(COORDINATES_CACHE_PATH)
    countries_cache = load_cache(COUNTRIES_CACHE_PATH)
    photo_dates_cache = load_cache(PHOTO_DATES_CACHE_PATH)
    map_links_cache = load_cache(MAP_LINKS_CACHE_PATH)
    addresses_cache = load_cache(ADDRESSES_CACHE_PATH)
    
    # Set up Google Sheets and Drive authentication
    scopes = [
        'https://www.googleapis.com/auth/spreadsheets.readonly',
        'https://www.googleapis.com/auth/drive.readonly'
    ]

    credentials = Credentials.from_service_account_file(
        'credentials.json', scopes=scopes)
    
    # Initialize Google Sheets client
    sheets_client = gspread.authorize(credentials)
    
    # Initialize Google Drive service
    drive_service = build('drive', 'v3', credentials=credentials)

    # Open the spreadsheet
    sheet = sheets_client.open_by_key(os.getenv('SHEET_ID')).sheet1

    # Stop before publishing if a renamed form question took a required column with it; the
    # live site keeps its last good version
    missing_required, missing_optional = check_columns(sheet.row_values(1))
    if missing_required:
        raise ValueError(f"The sheet has no {', '.join(repr(c) for c in missing_required)} column. Was a form question renamed?")
    if missing_optional:
        report_warnings('Missing sheet column', 'Sheet columns not found (those fields are empty on the site)', [
            f"No '{column}' column. Was that form question renamed?" for column in missing_optional
        ])

    # Get all records
    records = sheet.get_all_records()
    # Each place is the list of its visits, in sheet order
    places = []
    errors = []
    duplicates = []
    unread_links = set()
    date_problems = []
    
    # Track which images we've already downloaded
    processed_images = set()
    photos_dated = 0
    dated_by_submission = []
    
    for idx, record in enumerate(records):
        place_name = get_field(record, 'Place Name')
        try:
            # Skip empty rows
            if not place_name:
                continue

            print(f"\nProcessing row {idx + 2}: {place_name}")

            location = find_location(
                place_name,
                get_field(record, 'Address (copied from Google Maps)'),
                get_field(record, 'Lat/Long from Google Maps'),
                coordinates_cache, map_links_cache, addresses_cache
            )
            address, coordinates = location['address'], location['coordinates']
            lat, lng = coordinates or (None, None)
            if location['unread_link']:
                unread_links.add(idx)

            city = parse_city(address) if address else None
            if not city and coordinates:
                city = lookup_country(lat, lng, countries_cache)

            review = {
                'id': idx,
                'name': place_name,
                'tier': parse_tier(get_field(record, 'Tier Rating'), get_field(record, 'Add a plus (e.g., B+)')),
                'ordered': get_field(record, 'What did you order?'),
                'notes': get_field(record, 'Notes'),
                'imagePath': None,  # Stays None if no image or download failed
                'lat': lat,
                'lng': lng,
                'address': address,
                'city': city,
            }

            # Before the photo, so a row that can't be published doesn't use it up
            place = find_place(review, places)

            # Extract file ID from the image URL/ID
            file_id = None
            image_url = get_field(record, 'Upload a picture!')
            if image_url:
                file_id = extract_file_id(image_url)
                if not file_id:
                    print(f"Could not find a Drive file ID in the photo link for {place_name}")
                elif file_id in processed_images:
                    # A photo belongs to the first visit that has it. A copied row that still has
                    # another visit's photo gets neither the photo nor its date
                    print(f"The photo for {place_name} is already used by a row above")
                    file_id = None
            photo_date = photo_taken_date(drive_service, file_id, photo_dates_cache) if file_id else None

            reviewed = parse_timestamp(get_field(record, 'Timestamp'))
            entered_cell = get_field(record, 'When did you go?')
            entered = parse_entered_date(entered_cell)
            visited, visited_from = visit_date(entered, photo_date, reviewed)
            review.update({
                'reviewed': reviewed,
                'visited': visited,
                # Where the date came from: 'entered' on the form, 'photo' (when it was taken), or 'review'
                # (the submission date)
                'visitedFrom': visited_from,
                'lastUpdated': datetime.now().isoformat(),
            })

            # Keep the first of a review sent twice, unless it was sent again to add the photo
            duplicate = find_duplicate(review, place) if place else None
            if duplicate and (duplicate['imagePath'] or not file_id):
                duplicates.append(f"Left out row {idx + 2} ({place_name}): it's the same review as row {duplicate['id'] + 2}")
                print(duplicates[-1])
                continue

            if file_id:
                image_fields = download_and_save_image(drive_service, file_id, place_name)
                if image_fields:
                    review.update(image_fields)
                    processed_images.add(file_id)
                    print(f"Photo for {place_name}: {describe_photo_date(photo_date, reviewed)}")
                    if photo_date:
                        photos_dated += 1

            if entered:
                problem = entered_date_problem(entered, photo_date, reviewed)
            else:
                problem = "isn't a date like 10/5/2026" if entered_cell else None
            if problem:
                date_problems.append(describe_date_problem(idx + 2, place_name, entered_cell, problem, visited, visited_from))
            elif visited_from == 'review':
                dated_by_submission.append(place_name)

            if duplicate:
                duplicates.append(f"Left out row {duplicate['id'] + 2} ({place_name}): it's the same review as row {idx + 2}, which has a photo")
                # The second time, she may not have filled in the location again
                located = duplicate if lat is None else review
                place[place.index(duplicate)] = {**review, **{field: located[field] for field in LOCATION_FIELDS}}
            elif place:
                print(f"Another visit to {place[0]['name']} (row {place[0]['id'] + 2})")
                place.append(review)
            else:
                places.append([review])
            print(f"Successfully processed {place_name}")

        except Exception as e:
            error_msg = f"Row {idx + 2} ({place_name}): {str(e)}"
            errors.append(error_msg)
            print(error_msg)
            continue

    # Save the updated geocoding caches
    save_cache(COORDINATES_CACHE_PATH, coordinates_cache)
    save_cache(COUNTRIES_CACHE_PATH, countries_cache)
    save_cache(PHOTO_DATES_CACHE_PATH, photo_dates_cache)
    save_cache(MAP_LINKS_CACHE_PATH, map_links_cache)
    save_cache(ADDRESSES_CACHE_PATH, addresses_cache)

    if errors:
        print("\nProcessing completed with errors:")
        for error in errors:
            print(f"- {error}")
        report_skipped_rows(errors)

    not_on_map = find_missing_pins(places, unread_links)
    if not_on_map:
        report_warnings('Not on the map', 'Reviews in the list but not on the map', not_on_map)

    if date_problems:
        report_warnings('Check a date', "Dates in 'When did you go?' that look mistyped", date_problems)

    repeat_visits = describe_repeat_visits(places) + duplicates
    for line in repeat_visits:
        print(line)
    write_summary('Repeat visits', repeat_visits)

    report_undated_reviews(dated_by_submission)

    empty_fields = find_empty_fields([visit for place in places for visit in place])
    if empty_fields:
        report_warnings('Mostly empty field', 'Fields empty on most reviews', empty_fields)

    # Save to public folder instead of src
    output_path = Path('public/data/places.json')
    output_path.parent.mkdir(parents=True, exist_ok=True)
    
    # Add error handling for file writing
    try:
        with output_path.open('w', encoding='utf-8') as f:
            json.dump([build_place(place) for place in places], f, indent=2, ensure_ascii=False)
        print(f"\nSuccessfully saved data to {output_path}")
    except Exception as e:
        print(f"Error saving JSON file: {e}")
        raise
    
    print(f"\nProcessed {sum(map(len, places))} reviews of {len(places)} places successfully")
    print(f"Downloaded {len(processed_images)} images, {photos_dated} with the date they were taken")
    print(f"Cached {len(coordinates_cache)} coordinates")
    print(f"Skipped {len(errors)} reviews due to errors")

if __name__ == "__main__":
    try:
        fetch_and_process_data()
    except Exception as e:
        print(f"Fatal error: {e}")
        raise