"""
Unit tests for the pure parts of fetch_data.py: run with `pytest scripts`
"""
import json
from datetime import datetime, timedelta

import pytest
from PIL import Image

import fetch_data as fd


@pytest.mark.parametrize('address, city', [
    ('4709 Liberty Ave, Pittsburgh, PA 15224', 'Pittsburgh'),
    ('Wean Hall, Hamerschlag Dr, Pittsburgh, PA 15213', 'Pittsburgh'),
    ('1600 Pennsylvania Avenue NW, Washington, DC 20500', 'Washington'),
    ('578 Driggs Ave, Brooklyn, NY 11211', 'New York'),
    ('27-53 Jackson Ave, Long Island City, NY 11101', 'New York'),
    ('767 Centre St, Jamaica Plain, MA 02130', 'Boston'),
    ('16051 Cleveland St, Redmond, WA 98052', 'Seattle'),
    ('1234 Main St, Austin, TX 78701-1234', 'Austin'),
    ('Sturegatan 8, 114 35 Stockholm, Sweden', 'Stockholm'),
    ('Japan, 〒104-0061 Tokyo, Chuo City, Ginza, 6 Chome−9−5 ギンザコマツ東館 12F', 'Tokyo'),
    # Every Hawaii review is filed under Hawaii, even without a comma before the city
    ('1455 S Kihei Rd, Kihei, HI 96753', 'Hawaii'),
    ('3750 Wailea Alanui Dr, Wailea, HI 96753', 'Hawaii'),
    ('Kūhiō Ave. #143 Honolulu, HI 96815', 'Hawaii'),
    # The Maps app puts Japan last, and can leave out the country
    ('2 Chome-3-1 Nihonbashimuromachi, Chuo City, Tokyo 103-0027, Japan', 'Tokyo'),
    ('Av. de Ramón y Cajal, 54, 43005 Tarragona', 'Tarragona'),
    ('S.da Nuova, 27100 Pavia PV', 'Pavia'),
    ('Damrak 1, 1012 LG Amsterdam, Netherlands', 'Amsterdam'),
])
def test_parse_city(address, city):
    assert fd.parse_city(address) == city


@pytest.mark.parametrize('address', [
    '',
    'Pittsburgh',
    # UK postcodes follow the city, which the parser doesn't handle; these fall back to the country
    '221B Baker St, London NW1 6XE, UK',
    # The number and street aren't a postcode and city
    '12 Haji Ln, Singapore 189207',
])
def test_parse_city_gives_up(address):
    assert fd.parse_city(address) is None


@pytest.mark.parametrize('address, stripped', [
    ('3531 Washington St Suite 103, Jamaica Plain, MA 02130', '3531 Washington St, Jamaica Plain, MA 02130'),
    ('123 Main St #2, Pittsburgh, PA 15213', '123 Main St, Pittsburgh, PA 15213'),
    ('5 Elm St Unit B, Boston, MA 02115', '5 Elm St, Boston, MA 02115'),
    ('3016 Guadalupe St Ste B175, Austin, TX 78705', '3016 Guadalupe St, Austin, TX 78705'),
    ('16614 Hamilton Pool Rd Bldg 3, Austin, TX 78738', '16614 Hamilton Pool Rd, Austin, TX 78738'),
    ('5 Elm St Ste. A, Boston, MA 02115', '5 Elm St, Boston, MA 02115'),
    ('500 Main St Bldg 2 Ste 110, Austin, TX 78701', '500 Main St, Austin, TX 78701'),
    # FL is Florida, and Ste before a name is Sainte, not a floor or a suite
    ('1235 E Colonial Dr, Orlando, FL 32803', '1235 E Colonial Dr, Orlando, FL 32803'),
    ('100 Rue Ste-Catherine, Montreal, QC', '100 Rue Ste-Catherine, Montreal, QC'),
    ('12 Rue Ste Anne, Quebec, QC', '12 Rue Ste Anne, Quebec, QC'),
])
def test_strip_unit(address, stripped):
    assert fd.strip_unit(address) == stripped


@pytest.mark.parametrize('address, without_city', [
    ('101 Edgewood Ave, Pittsburgh, PA 15218', '101 Edgewood Ave, PA 15218'),
    ('Wean Hall, Hamerschlag Dr, Pittsburgh, PA 15213', 'Wean Hall, Hamerschlag Dr, PA 15213'),
    ('1234 Main St, Austin, TX 78701-1234', '1234 Main St, TX 78701-1234'),
    # Only US addresses with a state and ZIP
    ('Sturegatan 8, 114 35 Stockholm, Sweden', 'Sturegatan 8, 114 35 Stockholm, Sweden'),
    ('Pittsburgh, PA 15213', 'Pittsburgh, PA 15213'),
])
def test_drop_us_city(address, without_city):
    assert fd.drop_us_city(address) == without_city


@pytest.mark.parametrize('cells, grade', [
    (('A', ''), 'A'),
    (('a', ''), 'A'),
    ((' b ', '+'), 'B+'),
    (('C+', ''), 'C+'),
    (('C+', '+'), 'C+'),
    (('S', 'Add a plus +'), 'S+'),
])
def test_parse_tier(cells, grade):
    assert fd.parse_tier(*cells) == grade


@pytest.mark.parametrize('cells', [('', ''), ('  ', ''), ('Same as before', ''), ('same', '+')])
def test_parse_tier_without_a_new_grade(cells):
    assert fd.parse_tier(*cells) is None


@pytest.mark.parametrize('tier', ['E', 'G', 'A-', 'AA'])
def test_parse_tier_rejects_unknown(tier):
    with pytest.raises(ValueError):
        fd.parse_tier(tier, '')


def test_parse_timestamp():
    assert fd.parse_timestamp('10/5/2026 14:03:22') == '2026-10-05'
    assert fd.parse_timestamp('1/9/2025 9:41:07') == '2025-01-09'
    assert fd.parse_timestamp('') is None
    assert fd.parse_timestamp('yesterday') is None


def test_parse_photo_date():
    assert fd.parse_photo_date('2024:11:18 14:03:22') == '2024-11-18'
    assert fd.parse_photo_date('2024-11-18T23:59:59Z') == '2024-11-18'
    assert fd.parse_photo_date('0000:00:00 00:00:00') is None
    assert fd.parse_photo_date('') is None
    assert fd.parse_photo_date(None) is None


def test_parse_entered_date():
    assert fd.parse_entered_date('10/5/2026') == '2026-10-05'
    assert fd.parse_entered_date('2026-10-05') == '2026-10-05'
    assert fd.parse_entered_date('10/5/26') == '2026-10-05'
    assert fd.parse_entered_date(' 1/9/2025 ') == '2025-01-09'
    assert fd.parse_entered_date('') is None
    assert fd.parse_entered_date('last Tuesday') is None


def test_visit_date():
    # A date Isa entered wins, then the photo's, since she often reviews days after going
    assert fd.visit_date('2025-01-01', '2025-01-02', '2025-01-09') == ('2025-01-01', 'entered')
    assert fd.visit_date(None, '2025-01-02', '2025-01-09') == ('2025-01-02', 'photo')
    assert fd.visit_date(None, '2025-01-09', '2025-01-09') == ('2025-01-09', 'photo')
    # A date after the review was submitted is a typo or a wrong camera clock
    assert fd.visit_date('2031-01-01', '2025-01-02', '2025-01-09') == ('2025-01-02', 'photo')
    assert fd.visit_date(None, '2031-01-01', '2025-01-09') == ('2025-01-09', 'review')
    assert fd.visit_date(None, None, '2025-01-09') == ('2025-01-09', 'review')
    assert fd.visit_date(None, '2025-01-02', None) == ('2025-01-02', 'photo')
    assert fd.visit_date(None, None, None) == (None, 'review')


def test_entered_dates_that_must_be_typos():
    # CaPhe.in's date was typed as 2006, and the photo says 2026
    assert fd.visit_date('2006-11-01', '2026-11-01', '2026-12-07') == ('2026-11-01', 'photo')
    assert 'another year' in fd.entered_date_problem('2006-11-01', '2026-11-01', '2026-12-07')
    # Also when the wrong year is a likely one
    assert fd.visit_date('2025-11-01', '2026-11-01', '2026-12-07') == ('2026-11-01', 'photo')
    # Too long ago, with no photo date to go by, or one that doesn't match
    assert fd.visit_date('2006-11-01', None, '2026-12-07') == ('2026-12-07', 'review')
    assert fd.visit_date('2006-11-01', '2026-11-02', '2026-12-07') == ('2026-11-02', 'photo')
    assert 'long ago' in fd.entered_date_problem('2006-11-01', None, '2026-12-07')
    assert 'after' in fd.entered_date_problem('2026-12-09', None, '2026-12-07')
    # Sent from Tokyo in the morning, it's still the day before on the form's clock
    assert fd.entered_date_problem('2026-12-08', None, '2026-12-07') is None
    # A row typed into the sheet has no submission date to compare with
    next_year = (datetime.now() + timedelta(days=365)).date().isoformat()
    assert fd.entered_date_problem(next_year, None, None)


def test_entered_dates_that_could_be_right():
    assert fd.entered_date_problem('2023-05-01', None, '2026-12-07') is None
    assert fd.entered_date_problem('2023-05-01', '2026-11-01', '2026-12-07') is None
    assert fd.entered_date_problem('2026-11-01', '2026-11-01', '2026-12-07') is None
    # A photo from a camera with the wrong year can't correct her
    assert fd.visit_date('2026-11-01', '2031-11-01', '2026-12-07') == ('2026-11-01', 'entered')


def test_describe_date_problem():
    message = fd.describe_date_problem(56, 'CaPhe.in', '11/1/2006', 'is too long ago', '2026-11-01', 'photo')
    assert message == ("Row 56 (CaPhe.in): '11/1/2006' in 'When did you go?' is too long ago, so the site shows 11/1/2026, "
                       "when the photo was taken. Fix it in the sheet")
    assert 'no date' in fd.describe_date_problem(56, 'CaPhe.in', 'May', "isn't a date", None, 'review')


def test_describe_photo_date():
    assert fd.describe_photo_date('2025-01-02', '2025-01-09') == 'taken 2025-01-02'
    assert 'no capture date' in fd.describe_photo_date(None, '2025-01-09')
    assert 'ignored' in fd.describe_photo_date('2031-01-01', '2025-01-09')


def test_get_field():
    record = {'Place Name': '  Haan Coffee ', 'Tier Rating': 5}
    assert fd.get_field(record, 'Place Name') == 'Haan Coffee'
    # gspread returns numbers for numeric-looking cells
    assert fd.get_field(record, 'Tier Rating') == '5'
    assert fd.get_field(record, 'Notes') == ''


@pytest.mark.parametrize('url, file_id', [
    ('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345', '1AbCdEfGhIjKlMnOpQrStUvWxYz012345'),
    ('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view', '1AbCdEfGhIjKlMnOpQrStUvWxYz012345'),
    ('1AbCdEfGhIjKlMnOpQrStUvWxYz012345', '1AbCdEfGhIjKlMnOpQrStUvWxYz012345'),
    ('https://example.com/photo.jpg', None),
    ('', None),
])
def test_extract_file_id(url, file_id):
    assert fd.extract_file_id(url) == file_id


def test_parse_coordinates():
    assert fd.parse_coordinates('40.4406, -79.9959') == (40.4406, -79.9959)
    lat, lng = fd.parse_coordinates('''37°46'29.7"N 122°25'09.9"W''')
    assert lat == pytest.approx(37.77492, abs=1e-4)
    assert lng == pytest.approx(-122.41942, abs=1e-4)
    assert fd.parse_coordinates('37.7749° N, 122.4194° W') == (37.7749, -122.4194)
    assert fd.parse_coordinates('') is None
    assert fd.parse_coordinates('somewhere nice') is None


def test_safe_filename_is_stable():
    name = fd.get_safe_filename("Nana's Green Tea", 'abc123')
    assert name == fd.get_safe_filename("Nana's Green Tea", 'abc123')
    assert name.startswith('nana-s-green-tea-') and name.endswith('.jpg')


def test_resize_image_applies_rotation_and_shrinks(tmp_path):
    # A landscape photo tagged "rotate 90°", the way phones save portrait shots
    source = tmp_path / 'phone.jpg'
    exif = Image.Exif()
    exif[0x0112] = 6
    Image.new('RGB', (2000, 1000), 'green').save(source, exif=exif)

    assert fd.resize_image(source, tmp_path / 'large.jpg') == (800, 1600)
    assert fd.resize_image(source, tmp_path / 'thumb.jpg', fd.THUMB_SIZE, quality=78) == (240, 480)
    with Image.open(tmp_path / 'thumb.jpg') as thumb:
        assert thumb.size == (240, 480)


@pytest.mark.parametrize('name, kind', [('photo.jpg', 'JPEG'), ('thumb.webp', 'WEBP')])
def test_resize_image_drops_where_the_photo_was_taken(tmp_path, name, kind):
    source = tmp_path / 'phone.jpg'
    exif = Image.Exif()
    exif[0x010F] = 'Apple'
    exif.get_ifd(0x8825)[1] = 'N'
    exif.get_ifd(0x8825)[2] = (40.0, 26.0, 46.0)
    Image.new('RGB', (2000, 1000), 'green').save(source, exif=exif)
    with Image.open(source) as original:
        assert original.getexif().get_ifd(0x8825)

    fd.resize_image(source, tmp_path / name)
    with Image.open(tmp_path / name) as resized:
        assert resized.format == kind
        assert not resized.getexif()


def test_describe_missing_pin():
    assert "'1 Nowhere Rd'" in fd.describe_missing_pin(12, 'Lost Cafe', '1 Nowhere Rd')
    assert 'no address' in fd.describe_missing_pin(12, 'Lost Cafe', '')
    assert "couldn't read the Google Maps link" in fd.describe_missing_pin(12, 'Lost Cafe', '', unread_link=True)
    assert 'Add the address to say which one' in fd.describe_missing_pin(12, 'Starbucks', '', namesakes=2)
    assert 'which one' not in fd.describe_missing_pin(12, 'Starbucks', '1 Nowhere Rd', namesakes=2)


def test_check_columns():
    headers = ['Timestamp', 'Place Name', 'Tier Rating', 'Notes']
    missing_required, missing_optional = fd.check_columns(headers)
    assert missing_required == []
    assert 'Upload a picture!' in missing_optional and 'Notes' not in missing_optional

    missing_required, _ = fd.check_columns(['Timestamp', 'Name of the place', 'Tier Rating'])
    assert missing_required == ['Place Name']


def test_find_empty_fields():
    filled = {'ordered': 'Iced matcha latte', 'notes': 'Yum', 'imagePath': 'images/a.jpg'}
    assert fd.find_empty_fields([filled] * 10) == []
    # A few reviews without photos is normal
    assert fd.find_empty_fields([filled] * 8 + [{**filled, 'imagePath': None}] * 2) == []
    # Every review losing its notes means the column was renamed
    problems = fd.find_empty_fields([{**filled, 'notes': ''}] * 10)
    assert len(problems) == 1 and "'Notes'" in problems[0]
    # Too few reviews to tell
    assert fd.find_empty_fields([{**filled, 'notes': ''}] * 3) == []


class FailingDrive:
    """
    A Drive service whose every request fails the way Google's do, with the photo's link in the error
    """
    def files(self):
        return self

    def get(self, fileId, fields=None):
        raise RuntimeError(f'<HttpError 404 when requesting https://www.googleapis.com/drive/v3/files/{fileId}?alt=media '
                           f'returned "File not found: {fileId}.">')

    get_media = get


def test_photo_errors_keep_the_drive_file_out_of_the_public_log(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    assert fd.download_and_save_image(FailingDrive(), 'secret-file-id', 'Kijitora') is None
    assert fd.photo_taken_date(FailingDrive(), 'secret-file-id', {}) is None
    log = capsys.readouterr().out
    assert log.count('404') == 2 and 'Kijitora' in log
    assert 'secret-file-id' not in log


@pytest.fixture
def web(monkeypatch):
    """
    Stands in for the internet: maps URLs to the redirect or the JSON they answer with, and records the
    requests. Nominatim is by its search text, or by "lat,lng" for a reverse lookup
    """
    class Response:
        def __init__(self, answer):
            self.answer = answer
            self.headers = {'Location': answer} if isinstance(answer, str) else {}

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def raise_for_status(self):
            pass

        def json(self):
            return self.answer

    class Web(dict):
        requests = []

        def get(self, url, params=None, **_):
            key = url if 'nominatim' not in url else params.get('q') or f"{params['lat']},{params['lon']}"
            self.requests.append(key)
            if self.get_answer(key) is ConnectionError:
                raise ConnectionError('no network')
            return Response(self.get_answer(key))

        def get_answer(self, key):
            return super().get(key, [])

    answers = Web()
    answers.requests = []
    monkeypatch.setattr(fd.requests, 'get', answers.get)
    monkeypatch.setattr(fd.time, 'sleep', lambda _: None)
    return answers


DRIGGS = {'house_number': '578', 'road': 'Driggs Avenue', 'quarter': 'Williamsburg', 'suburb': 'Brooklyn', 'city': 'New York',
          'state': 'New York', 'ISO3166-2-lvl4': 'US-NY', 'postcode': '11211', 'country': 'United States', 'country_code': 'us'}


@pytest.mark.parametrize('parts, address, city', [
    (DRIGGS, '578 Driggs Ave, Brooklyn, NY 11211', 'New York'),
    ({**DRIGGS, 'house_number': '731', 'road': 'Lexington Avenue', 'quarter': None, 'suburb': 'Manhattan', 'postcode': '10022'},
     '731 Lexington Ave, New York, NY 10022', 'New York'),
    ({'house_number': '311', 'road': 'South Craig Street', 'city': 'Pittsburgh', 'ISO3166-2-lvl4': 'US-PA', 'postcode': '15213',
      'country_code': 'us'}, '311 S Craig St, Pittsburgh, PA 15213', 'Pittsburgh'),
    ({'house_number': '1600', 'road': 'Pennsylvania Avenue Northwest', 'city': 'Washington', 'ISO3166-2-lvl4': 'US-DC',
      'postcode': '20500', 'country_code': 'us'}, '1600 Pennsylvania Ave NW, Washington, DC 20500', 'Washington'),
    ({'house_number': '8', 'road': 'Sturegatan', 'city': 'Stockholm', 'postcode': '114 35', 'country': 'Sweden',
      'country_code': 'se'}, 'Sturegatan 8, 114 35 Stockholm, Sweden', 'Stockholm'),
    ({'road': 'Miyuki Street', 'neighbourhood': 'Ginza 6', 'city': 'Chuo', 'ISO3166-2-lvl4': 'JP-13', 'postcode': '104-0061',
      'country': 'Japan', 'country_code': 'jp'}, 'Ginza 6, Chuo, Tokyo 104-0061, Japan', 'Tokyo'),
    ({'neighbourhood': 'Giommachi', 'city': 'Kyoto', 'province': 'Kyoto Prefecture', 'postcode': '605-0062',
      'country': 'Japan', 'country_code': 'jp'}, 'Giommachi, Kyoto 605-0062, Japan', 'Kyoto'),
    ({'house_number': '25', 'road': 'Monmouth Street', 'city': 'Greater London', 'postcode': 'WC2H 9EU',
      'country': 'United Kingdom', 'country_code': 'gb'}, '25 Monmouth Street, London WC2H 9EU, United Kingdom', None),
    ({'road': 'Vía Centenario', 'city': 'Ancón', 'country': 'Panama', 'country_code': 'pa'}, 'Vía Centenario, Ancón, Panama', None),
    ({}, '', None),
])
def test_format_address(parts, address, city):
    assert fd.format_address(parts) == address
    assert fd.parse_city(address) == city


def test_format_address_without_the_house_number():
    assert fd.format_address(DRIGGS, exact=False) == 'Driggs Ave, Brooklyn, NY 11211'


@pytest.mark.parametrize('text, link, around', [
    ('578 Driggs Ave, Brooklyn, NY 11211', None, '578 Driggs Ave, Brooklyn, NY 11211'),
    ('https://maps.app.goo.gl/abc?g_st=ic', 'https://maps.app.goo.gl/abc?g_st=ic', ''),
    ('Check out Kijitora! https://maps.app.goo.gl/abc.', 'https://maps.app.goo.gl/abc', 'Check out Kijitora!'),
    ('Kijitora\n(718) 555-0100\nhttps://maps.app.goo.gl/abc', 'https://maps.app.goo.gl/abc', 'Kijitora, (718) 555-0100'),
    ('maps.app.goo.gl/abc', 'https://maps.app.goo.gl/abc', ''),
    ('goo.gl/maps/abc', 'https://goo.gl/maps/abc', ''),
    ('www.google.com/maps/place/X', 'https://www.google.com/maps/place/X', ''),
])
def test_split_link(text, link, around):
    assert fd.split_link(text) == (link, around)


@pytest.mark.parametrize('url, allowed', [
    ('https://maps.app.goo.gl/abc', True),
    ('https://goo.gl/maps/abc', True),
    ('https://maps.google.com?q=X', True),
    ('https://www.google.co.uk/maps/place/X', True),
    ('https://consent.google.com/m?continue=x', True),
    # Private links, and lookalikes
    ('https://drive.google.com/open?id=1AbC', False),
    ('https://photos.app.goo.gl/abc', False),
    ('https://google.com.evil.com/maps', False),
    ('https://google.com@evil.com/maps', False),
    ('https://notgoogle.com/maps', False),
    ('file://www.google.com/maps', False),
    ('', False),
])
def test_is_maps_url(url, allowed):
    assert fd.is_maps_url(url) is allowed


# Real URLs, as Google's short links gave them in December 2026
BASKIN = ('https://www.google.com/maps/place/Jack+Baskin+Engineering/@37.0003791,-122.0657715,17z/data=!3m2!4b1!5s0x808e417502d57005:'
          '0x8580897e73d60a70!4m6!3m5!1s0x808e4174e0eafc51:0x13397e072d0f2a67!8m2!3d37.0003748!4d-122.0631966!16zL20vMGJwMG1k?entry=tts')
LAGHMAN = ('https://maps.google.com?q=Laghman+Express,+6201+20th+Ave,+Brooklyn,+NY+11204&ftid=0x89c245ab28ecb10f:0x7cc9d27ab2a327c0'
           '&entry=gps&lucs=,94224825,94227247&g_ep=CAISEjI1LjI3')


@pytest.mark.parametrize('url, spot', [
    (BASKIN, {'pin': (37.0003748, -122.0631966)}),
    (BASKIN.replace('!', '%21'), {'pin': (37.0003748, -122.0631966)}),
    # The last pin is the place
    ('https://www.google.com/maps/place/X/@1.5,2.5,17z/data=!3d1.1!4d2.1!4m6!3d40.7!4d-73.9', {'pin': (40.7, -73.9)}),
    (LAGHMAN, {'text': 'Laghman Express, 6201 20th Ave, Brooklyn, NY 11204'}),
    ('https://www.google.com/maps/search/?api=1&query=578+Driggs+Ave', {'text': '578 Driggs Ave'}),
    ('https://www.google.com/maps/search/?api=1&query=40.7165%2C-73.9572', {'pin': (40.7165, -73.9572)}),
    ('https://www.google.com/maps/search/40.7165,+-73.9572?entry=tts', {'pin': (40.7165, -73.9572)}),
    ('https://www.google.com/maps/place/Kijitora/@40.7165,-73.9572,17z', {'text': 'Kijitora', 'view': (40.7165, -73.9572)}),
    ('https://www.google.com/maps/@46.3884,7.60295,3a,75y,90t/data=!3m8!1e2', {'view': (46.3884, 7.60295)}),
    # The middle of a zoomed-out map, a route, or search results isn't the place
    ('https://www.google.com/maps/@40.44,-79.99,12z', {}),
    ('https://www.google.com/maps/dir/A/B/@40.4452,-79.9943,17z', {}),
    ('https://www.google.com/maps/search/coffee/@40.4452,-79.9943,17z', {'text': 'coffee'}),
    ('https://maps.app.goo.gl/abc', {}),
])
def test_read_maps_url(url, spot):
    assert fd.read_maps_url(url) == spot


@pytest.mark.parametrize('text, name, address', [
    ('Laghman Express, 6201 20th Ave, Brooklyn, NY 11204', 'Laghman', '6201 20th Ave, Brooklyn, NY 11204'),
    ('Kijitora, 578 Driggs Ave, Brooklyn, NY 11211, USA', 'Kijitora', '578 Driggs Ave, Brooklyn, NY 11211'),
    # A link to an address has no name
    ('75 5th Ave, Brooklyn, NY 11217', 'Sawa', '75 5th Ave, Brooklyn, NY 11217'),
    ('Sturegatan 8, 114 35 Stockholm, Sweden', 'Pascal', 'Sturegatan 8, 114 35 Stockholm, Sweden'),
    ('Av. de Ramón y Cajal, 54, 43005 Tarragona', 'Tea House', 'Av. de Ramón y Cajal, 54, 43005 Tarragona'),
    # Names with a number, a comma, or both
    ('888 Bakery & Cafe, 12 Main St, Pittsburgh, PA 15213', 'Bakery', '12 Main St, Pittsburgh, PA 15213'),
    ('Matcha, Please, 12 Main St, Pittsburgh, PA 15213', 'Matcha Please', '12 Main St, Pittsburgh, PA 15213'),
    ('888 Bakery, 12 Haji Ln, Singapore 189207', '888 Bakery', '12 Haji Ln, Singapore 189207'),
    ('12 Main St, Suite 5, Pittsburgh, PA 15213', 'X', '12 Main St, Suite 5, Pittsburgh, PA 15213'),
    ('La Prima, Wean Hall, Hamerschlag Dr, Pittsburgh, PA 15213', 'La Prima', 'Wean Hall, Hamerschlag Dr, Pittsburgh, PA 15213'),
    ('Tea House, Av. de Ramón y Cajal, 54, 43005 Tarragona', 'Tea House', 'Av. de Ramón y Cajal, 54, 43005 Tarragona'),
    # No street to find
    ('Jack Baskin Engineering', 'X', ''),
    ('Matcha Pop-up, Des Moines, IA', 'X', ''),
    ('', 'X', ''),
])
def test_street_address(text, name, address):
    assert fd.street_address(text, name) == address


def locate(address='', lat_long='', name='Kijitora', links=None):
    found = fd.find_location(name, address, lat_long, {}, {} if links is None else links, {})
    return found['address'], found['coordinates'], found['unread_link']


def test_location_from_an_address_or_coordinates(web):
    web['578 Driggs Ave, Brooklyn, NY 11211'] = [{'lat': '40.7165', 'lon': '-73.9572'}]
    assert locate('578 Driggs Ave, Brooklyn, NY 11211') == ('578 Driggs Ave, Brooklyn, NY 11211', (40.7165, -73.9572), False)
    # The address is looked up first, then the coordinates used if it isn't found
    assert locate('578 Driggs Ave, Brooklyn, NY 11211', '1.5, 2.5')[1] == (40.7165, -73.9572)
    assert locate('1 Nowhere Rd', '1.5, 2.5') == ('1 Nowhere Rd', (1.5, 2.5), False)
    assert locate('', '1.5, 2.5') == ('', (1.5, 2.5), False)
    assert locate('1 Nowhere Rd') == ('1 Nowhere Rd', None, False)
    assert locate() == ('', None, False)


@pytest.mark.parametrize('cells', [
    ('https://maps.app.goo.gl/abc', ''),
    ('', 'https://maps.app.goo.gl/abc'),
    ('Check out Kijitora! https://maps.app.goo.gl/abc', ''),
])
def test_location_from_a_link_with_a_pin(web, cells):
    web['https://maps.app.goo.gl/abc'] = 'https://www.google.com/maps/place/Kijitora/@40.71,-73.95,17z/data=!8m2!3d40.7165!4d-73.9572'
    web['40.7165,-73.9572'] = {'address': DRIGGS}
    assert locate(*cells) == ('578 Driggs Ave, Brooklyn, NY 11211', (40.7165, -73.9572), False)


def test_location_from_an_app_link_with_an_address(web):
    web['https://maps.app.goo.gl/abc'] = LAGHMAN
    web['6201 20th Ave, Brooklyn, NY 11204'] = [{'lat': '40.618', 'lon': '-73.984'}]
    links = {}
    assert locate('https://maps.app.goo.gl/abc', links=links) == ('6201 20th Ave, Brooklyn, NY 11204', (40.618, -73.984), False)
    # Google isn't asked again, neither for the page this time nor for the link the next time
    assert web.requests.count('https://maps.app.goo.gl/abc') == 1 and LAGHMAN not in web.requests
    locate('https://maps.app.goo.gl/abc', links=links)
    assert web.requests.count('https://maps.app.goo.gl/abc') == 1


def test_location_from_an_app_link_whose_address_is_not_found(web):
    web['https://maps.app.goo.gl/abc'] = LAGHMAN
    assert locate('https://maps.app.goo.gl/abc') == ('6201 20th Ave, Brooklyn, NY 11204', None, False)
    assert locate('https://maps.app.goo.gl/abc', '40.618, -73.984')[1] == (40.618, -73.984)


def test_location_through_the_cookie_page(web):
    web['https://maps.app.goo.gl/abc'] = ('https://consent.google.com/m?continue=https://www.google.com/maps/place/X/'
                                          'data%3D!3d40.7165!4d-73.9572&gl=DE&hl=de')
    web['40.7165,-73.9572'] = {'address': DRIGGS}
    assert locate('https://maps.app.goo.gl/abc')[1] == (40.7165, -73.9572)
    assert not any('consent' in url for url in web.requests)


def test_location_from_the_middle_of_the_map_is_only_the_street(web):
    web['40.7165,-73.9572'] = {'address': DRIGGS}
    assert locate('https://www.google.com/maps/place/Kijitora/@40.7165,-73.9572,17z') == (
        'Driggs Ave, Brooklyn, NY 11211', (40.7165, -73.9572), False)


def test_an_address_beside_a_link_is_kept(web):
    web['578 Driggs Ave, Brooklyn, NY 11211'] = [{'lat': '40.7165', 'lon': '-73.9572'}]
    assert locate('Kijitora, 578 Driggs Ave, Brooklyn, NY 11211 https://maps.app.goo.gl/dead') == (
        '578 Driggs Ave, Brooklyn, NY 11211', (40.7165, -73.9572), False)
    assert web.requests == ['578 Driggs Ave, Brooklyn, NY 11211']


@pytest.mark.parametrize('answer', [[], ConnectionError, 'https://evil.com/maps/place/X/data=!3d1.5!4d2.5', 'https://maps.app.goo.gl/abc'])
def test_an_unreadable_link_is_never_published(web, answer):
    # Short links that are gone, offline, lead away from Google, or go in circles
    web['https://maps.app.goo.gl/abc'] = answer
    assert locate('https://maps.app.goo.gl/abc') == ('', None, True)
    assert locate('', 'https://maps.app.goo.gl/abc12') == ('', None, True)
    assert not any('evil' in url for url in web.requests)


def test_other_links_are_not_opened_or_logged(web, capsys):
    assert locate('https://drive.google.com/open?id=secret-file-id') == ('', None, True)
    assert web.requests == [] and 'secret-file-id' not in capsys.readouterr().out


PITTSBURGH = '5600 Walnut St, Pittsburgh, PA 15232'


def row(id, name, tier='B', lat=40.4517, lng=-79.9320, address='', city=None, **fields):
    reviewed = fields.pop('reviewed', f'2025-01-{id + 1:02d}')
    return {'id': id, 'name': name, 'tier': tier, 'lat': lat, 'lng': lng, 'address': address, 'city': city,
            'ordered': fields.pop('ordered', ''), 'notes': fields.pop('notes', f'Note {id}'), 'imagePath': fields.pop('imagePath', None),
            'reviewed': reviewed, 'visited': fields.pop('visited', reviewed), 'visitedFrom': fields.pop('visitedFrom', 'review'), **fields}


def unlocated(id, name, tier='B', **fields):
    return row(id, name, tier, lat=None, lng=None, **fields)


def group(rows):
    """
    Which rows end up together, by their ids
    """
    places = []
    for each in rows:
        place = fd.find_place(each, places)
        place.append(each) if place else places.append([each])
    return [[visit['id'] for visit in place] for place in places]


@pytest.mark.parametrize('a, b, same', [
    ('Starbucks', 'Starbucks (Walnut Street)', True),
    ("Georgie's Corner Cafe", 'Georgies Corner Cafe', True),
    ('Georgie’s Corner Cafe', "Georgie's Corner Café", True),
    ('Gimme! Coffee', 'Gimme Coffee', True),
    ('Dasher & Crank / Matcha Café', 'Dasher and Crank', True),
    ('The Screaming Parrots Cafe', 'Screaming Parrots', True),
    ('Sip House - Seattle Vietnamese Coffee Shop', 'Sip House', True),
    ('Bin Bông', 'bin bong', True),
    ('抹茶館 (Ginza)', '抹茶館', True),
    ('Starbucks (Japan)', 'Starbucks (Walnut Street)', False),
    ('Square Cafe', 'Spot of Coffee', False),
    ('Matcha Cafe Maiko', 'Maiko', False),
    ('La Prima', 'La Panaderia', False),
    ('抹茶館', '茶屋', False),
    ('!!!', '???', False),
])
def test_names_match(a, b, same):
    assert fd.names_match(a, b) is same and fd.names_match(b, a) is same


def test_visits_to_one_place_join():
    # Two spellings of one address are looked up 41 m apart
    assert group([row(0, 'Starbucks', lat=40.451659, lng=-79.931992),
                  row(1, 'Starbucks (Walnut Street)', lat=40.451802, lng=-79.93154)]) == [[0, 1]]


def test_other_places_stay_apart():
    # A chain in another city, neighbors 53 m apart, and two locations in one building
    assert group([row(0, 'Starbucks'), row(1, 'Starbucks', lat=35.67, lng=139.76)]) == [[0], [1]]
    assert group([row(0, 'Square Cafe', lat=40.4600795, lng=-79.9251253),
                  row(1, 'Spot of Coffee', lat=40.4596875, lng=-79.9247777)]) == [[0], [1]]
    assert group([row(0, 'Starbucks (Lobby)'), row(1, 'Starbucks (Roof)')]) == [[0], [1]]


def test_the_most_alike_name_wins_in_one_building():
    # The plain name joins the lobby, but doesn't pull the roof's next visit in with it
    assert group([row(0, 'Starbucks (Lobby)'), row(1, 'Starbucks (Roof)'), row(2, 'Starbucks'),
                  row(3, 'Starbucks (Roof)')]) == [[0, 2], [1, 3]]


def test_a_visit_without_a_location_joins_the_only_place_with_its_name():
    assert group([row(0, 'Sip House - Seattle Vietnamese Coffee Shop'), unlocated(1, 'Sip House', tier=None)]) == [[0, 1]]
    # Also when neither has one, or the address is misspelled so it can't be found
    assert group([unlocated(0, 'Sip House'), unlocated(1, 'Sip House')]) == [[0, 1]]
    assert group([row(0, 'Starbucks', address=PITTSBURGH, city='Pittsburgh'),
                  unlocated(1, 'Starbucks', address='5600 Wallnut St, Pittsburgh, PA', city=None)]) == [[0, 1]]


def test_a_visit_without_a_location_is_its_own_place_when_several_have_its_name():
    rows = [row(0, 'Starbucks'), row(1, 'Starbucks', lat=40.5), unlocated(2, 'Starbucks')]
    assert group(rows) == [[0], [1], [2]]
    with pytest.raises(ValueError, match='2 places have that name. Add the address'):
        fd.find_place(unlocated(3, 'Starbucks', tier=None), [[rows[0]], [rows[1]]])
    # Unless the rest of its name or its city says which one it is
    named = [row(0, 'Starbucks', city='Miami'), row(1, 'Starbucks (Walnut Street)', lat=40.5, city='Pittsburgh')]
    assert group([*named, unlocated(2, 'Starbucks (Walnut Street)')]) == [[0], [1, 2]]
    assert group([*named, unlocated(2, 'Starbucks', address='1 Nowhere Rd, Miami, FL 33131', city='Miami')]) == [[0, 2], [1]]


@pytest.mark.parametrize('address, city', [('1 Nowhere Rd, Miami, FL 33131', 'Miami'), ('99 Nowhere Rd, Pittsburgh, PA 15232', 'Pittsburgh')])
def test_an_address_that_is_not_found_can_still_say_it_is_another_place(address, city):
    known, lost = row(0, 'Starbucks', address=PITTSBURGH, city='Pittsburgh'), unlocated(1, 'Starbucks', address=address, city=city)
    assert group([known, lost]) == [[0], [1]]
    assert group([lost, known]) == [[1], [0]]


def test_a_place_without_a_location_takes_a_later_visits():
    first, second = unlocated(0, 'Kijitora'), row(1, 'Kijitora', address='578 Driggs Ave', city='New York')
    assert group([first, second]) == [[0, 1]]
    place = fd.build_place([first, second])
    assert (place['lat'], place['address'], place['city']) == (40.4517, '578 Driggs Ave', 'New York')
    # Any later one with the same name, somewhere else, is another location
    assert group([first, second, row(2, 'Kijitora', lat=35.67, lng=139.76)]) == [[0, 1], [2]]


def test_a_place_without_a_location_is_not_given_to_whichever_comes_next():
    # Row 2 could be a visit to either of the first two, so the new one in a third city doesn't get it
    rows = [row(0, 'Starbucks', city='Pittsburgh'), row(1, 'Starbucks', lat=25.77, lng=-80.19, city='Miami'),
            unlocated(2, 'Starbucks'), row(3, 'Starbucks', lat=30.26, lng=-97.74, city='Austin')]
    assert group(rows) == [[0], [1], [2], [3]]


def test_a_later_row_never_regroups_earlier_ones():
    rows = [row(0, 'Starbucks'), unlocated(1, 'Starbucks'), row(2, 'Starbucks', lat=35.67, lng=139.76), unlocated(3, 'Starbucks'),
            row(4, 'Starbucks (Roof)'), row(5, 'Starbucks', lat=35.671, lng=139.76), row(6, 'Kijitora')]
    final = group(rows)
    assert final == [[0, 1, 4], [2, 5], [3], [6]]
    for count in range(1, len(rows)):
        kept = [[id for id in place if id < count] for place in final]
        assert group(rows[:count]) == [place for place in kept if place]


def test_no_tier_on_a_new_place_is_skipped():
    for new in (row(0, 'Kettl Tea', tier=None), unlocated(0, 'Kettl Tea', tier=None)):
        with pytest.raises(ValueError, match='no tier'):
            fd.find_place(new, [])
    with pytest.raises(ValueError, match='at that address'):
        fd.find_place(row(1, 'Starbucks', tier=None, lat=35.67, address='1 Chome'), [[row(0, 'Starbucks')]])


@pytest.mark.parametrize('grades, current, was', [
    (['A', 'A+'], 'A+', 'A'),
    (['B+', 'A'], 'A', 'B+'),
    (['B', 'C+'], 'C+', 'B'),
    (['D', 'B', 'B'], 'B', 'D'),  # The last change, even after a visit with the same grade
    (['D', 'B', 'A'], 'A', 'B'),
    (['B', 'B'], 'B', None),
    (['A', None], 'A', None),
    (['D', 'B', None], 'B', 'D'),
])
def test_current_grade_and_the_one_before(grades, current, was):
    place = fd.build_place([row(i, 'X', tier) for i, tier in enumerate(grades)])
    assert place['tier'] == current and place.get('was') == was
    assert [visit['tier'] for visit in place['earlier']] == grades[-2::-1]


def test_a_place_with_one_visit_is_only_the_review():
    review = row(0, 'X', lastUpdated='2026-12-28')
    assert fd.build_place([review]) == review


def test_visits_go_by_date_and_undated_ones_by_their_row():
    visits = [row(0, 'X', 'C', visited='2025-03-01'),
              row(1, 'X', 'A', visited='2023-06-01'),  # An older visit added later
              row(2, 'X', 'B', reviewed=None)]  # Typed into the sheet without a date
    place = fd.build_place(visits)
    assert place['id'] == 2 and [visit['tier'] for visit in place['earlier']] == ['C', 'A']


def test_photo_and_location_come_from_the_newest_visit_that_has_them():
    photo = {'imagePath': 'images/old.jpg', 'thumbPath': 'images/old-thumb.webp', 'imageWidth': 3, 'imageHeight': 4}
    place = fd.build_place([row(0, 'X', address=PITTSBURGH, city='Pittsburgh', **photo),
                            row(1, 'X', lat=40.4518, city='United States'),
                            unlocated(2, 'X', address='5600 Wallnut St')])
    assert {field: place[field] for field in photo} == photo
    assert (place['lat'], place['address'], place['city']) == (40.4517, PITTSBURGH, 'Pittsburgh')
    assert [visit['imagePath'] for visit in place['earlier']] == [None, 'images/old.jpg']
    assert set(place['earlier'][0]) == set(fd.VISIT_FIELDS)
    # The pasted coordinates are all there is without an address
    assert fd.build_place([row(0, 'X'), row(1, 'X', lat=40.4518)])['lat'] == 40.4518


def test_find_duplicate():
    first = row(0, 'X', notes='Yum', visited='2025-01-01', visitedFrom='photo')
    assert fd.find_duplicate(row(1, 'X', notes='Yum'), [first]) is first
    assert fd.find_duplicate(row(1, 'X', notes='Yum!'), [first]) is None
    assert fd.find_duplicate(row(1, 'X', 'A', notes='Yum'), [first]) is None
    # The same words about another day, and a visit without any
    assert fd.find_duplicate(row(1, 'X', notes='Yum', visited='2025-01-05', visitedFrom='entered'), [first]) is None
    assert fd.find_duplicate(row(1, 'X', notes=''), [row(0, 'X', notes='')]) is None


def test_describe_repeat_visits():
    lines = fd.describe_repeat_visits([
        [row(10, 'Starbucks'), row(23, 'Starbucks (Walnut Street)')],
        [row(12, 'La Prima', lat=40.4427, lng=-79.9457)],
        [row(30, 'La Prima', lat=40.4445, lng=-79.9425)],
        [row(31, 'La Prima Espresso', lat=41.0)],
        [row(32, 'Jadu', lat=42.0)],
        [row(33, 'Jadoo', lat=42.0001)],
        [row(34, 'Square Cafe', lat=42.0006)],
        [unlocated(35, 'Jadu')],
    ])
    assert lines[0] == 'Starbucks: 2 visits (row 12, row 25)'
    assert len(lines) == 3
    assert 'La Prima (row 32) apart from La Prima (row 14)' in lines[1] and 'the same address' in lines[1]
    assert 'Jadoo (row 35) apart from Jadu (row 34), 11 m' in lines[2] and 'the same name' in lines[2]


def fetch(tmp_path, monkeypatch, rows, photo_dates=()):
    """
    Run the whole script on a made-up sheet and Drive, returning places.json and the run summary
    """
    class Sheet:
        sheet1 = property(lambda self: self)
        open_by_key = lambda self, _: self
        row_values = lambda self, _: fd.REQUIRED_COLUMNS + fd.OPTIONAL_COLUMNS
        get_all_records = lambda self: rows

    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv('GITHUB_STEP_SUMMARY', str(tmp_path / 'summary.md'))
    monkeypatch.setattr(fd.Credentials, 'from_service_account_file', lambda *_, **__: None)
    monkeypatch.setattr(fd.gspread, 'authorize', lambda _: Sheet())
    monkeypatch.setattr(fd, 'build', lambda *_, **__: None)
    monkeypatch.setattr(fd, 'photo_taken_date', lambda _, file_id, __: dict(photo_dates).get(file_id))
    monkeypatch.setattr(fd, 'download_and_save_image', lambda _, file_id, name: {
        'imagePath': f'images/{file_id}.jpg', 'thumbPath': f'images/{file_id}-thumb.webp', 'imageWidth': 3, 'imageHeight': 4})
    (tmp_path / 'summary.md').write_text('')
    fd.fetch_and_process_data()
    return json.loads((tmp_path / 'public/data/places.json').read_text()), (tmp_path / 'summary.md').read_text()


PHOTO, OTHER_PHOTO = 'a' * 30, 'b' * 30


def sheet_row(name, tier='B', address='', notes='', photo='', timestamp='12/7/2026 10:00:00', went='', lat_long='', ordered='Latte'):
    return {'Timestamp': timestamp, 'Place Name': name, 'Tier Rating': tier, 'Add a plus (e.g., B+)': '', 'What did you order?': ordered,
            'Notes': notes, 'Upload a picture!': photo, 'Lat/Long from Google Maps': lat_long,
            'Address (copied from Google Maps)': address, 'When did you go?': went}


def test_fetch_combines_visits(tmp_path, monkeypatch, web, capsys):
    web[PITTSBURGH] = [{'lat': '40.4517', 'lon': '-79.9320'}]
    places, summary = fetch(tmp_path, monkeypatch, [
        sheet_row('Starbucks', 'D', PITTSBURGH, 'Sweet', PHOTO, went='5/1/2024'),
        sheet_row('Lost Cafe', 'A', '1 Nowhere Rd'),
        sheet_row('Starbucks (Walnut Street)', 'B', PITTSBURGH, 'Better', went='2/1/2025'),
        sheet_row('Starbucks', 'Same as before', notes='Still good', went='3/1/2025'),
        sheet_row('Starbucks', 'Same as before', notes='Still good', went='3/1/2025'),
        sheet_row('Kettl Tea', ''),
    ])
    starbucks, lost = places
    assert (starbucks['id'], starbucks['tier'], starbucks['was'], starbucks['notes']) == (3, 'B', 'D', 'Still good')
    assert starbucks['imagePath'] == f'images/{PHOTO}.jpg' and starbucks['city'] == 'Pittsburgh'
    assert [visit['id'] for visit in starbucks['earlier']] == [2, 0]
    assert lost['lat'] is None and 'earlier' not in lost

    assert 'Starbucks: 3 visits (row 2, row 4, row 5)' in summary
    assert "Left out row 6 (Starbucks): it's the same review as row 5" in summary
    log = capsys.readouterr().out
    assert log.count('::warning') == 2
    assert "::warning title=Skipped a review::Row 7 (Kettl Tea): it has no tier" in log
    assert "::warning title=Not on the map::Row 3 (Lost Cafe): couldn't find '1 Nowhere Rd'" in log


def test_fetch_reports_mistyped_dates(tmp_path, monkeypatch, web, capsys):
    places, summary = fetch(tmp_path, monkeypatch, [
        sheet_row('CaPhe.in', lat_long='30.2, -97.7', photo=PHOTO, went='11/1/2006'),
        sheet_row('Jadu', lat_long='42.3, -71.1', went='last May'),
        sheet_row('Kettl Tea', lat_long='40.7, -73.9', went='5/1/2023'),
        sheet_row('Phinista', lat_long='42.4, -71.2'),
    ], {PHOTO: '2026-11-01'})
    assert [(place['visited'], place['visitedFrom']) for place in places] == [
        ('2026-11-01', 'photo'), ('2026-12-07', 'review'), ('2023-05-01', 'entered'), ('2026-12-07', 'review')]
    log = capsys.readouterr().out
    assert log.count('::warning title=Check a date::') == 2
    assert "Row 2 (CaPhe.in): '11/1/2006'" in log and "Row 3 (Jadu): 'last May'" in log
    # Only the review that says nothing about its date is listed as having none
    assert summary.split('submitted\n')[1].count('\n- ') == 1 and '- Phinista' in summary


def test_fetch_gives_a_photo_to_one_visit(tmp_path, monkeypatch, web):
    places, _ = fetch(tmp_path, monkeypatch, [
        # A row that isn't published doesn't use up its photo
        sheet_row('Kijitora', '', lat_long='40.7, -73.9', photo=PHOTO),
        sheet_row('Kijitora', 'S', lat_long='40.7, -73.9', photo=PHOTO, notes='Best'),
        # The next visit, from a copy of that row
        sheet_row('Kijitora', 'S', lat_long='40.7, -73.9', photo=PHOTO, notes='Still the best'),
    ], {PHOTO: '2026-11-01'})
    assert len(places) == 1 and places[0]['imagePath'] == f'images/{PHOTO}.jpg'
    assert (places[0]['visited'], places[0]['visitedFrom']) == ('2026-12-07', 'review')
    assert [(visit['id'], visit['visited'], visit['imagePath']) for visit in places[0]['earlier']] == [
        (1, '2026-11-01', f'images/{PHOTO}.jpg')]


def test_fetch_keeps_the_photo_of_a_review_sent_again(tmp_path, monkeypatch, web):
    places, summary = fetch(tmp_path, monkeypatch, [
        sheet_row('Kijitora', 'S', lat_long='40.7, -73.9', notes='Best'),
        sheet_row('Kijitora', 'S', photo=PHOTO, notes='Best'),
        sheet_row('Kijitora', 'S', photo=OTHER_PHOTO, notes='Best'),
    ])
    assert len(places) == 1 and 'earlier' not in places[0]
    assert (places[0]['imagePath'], places[0]['lat']) == (f'images/{PHOTO}.jpg', 40.7)
    assert summary.count('Left out row') == 2


def test_fetch_reports_a_link_it_cannot_read(tmp_path, monkeypatch, web, capsys):
    places, _ = fetch(tmp_path, monkeypatch, [sheet_row('Kijitora', address='Kijitora\nhttps://maps.app.goo.gl/dead')])
    assert places[0]['address'] == '' and places[0]['lat'] is None
    assert "::warning title=Not on the map::Row 2 (Kijitora): couldn't read the Google Maps link" in capsys.readouterr().out


def test_warnings_stay_on_one_line(monkeypatch, capsys):
    # The tests run in Actions too, where this would write to the deploy's own summary
    monkeypatch.delenv('GITHUB_STEP_SUMMARY', raising=False)
    fd.report_warnings('Not on the map', 'Heading', ["Row 2 (X): couldn't find '1 Main St\nPittsburgh'"])
    assert capsys.readouterr().out.count('\n') == 1


def test_metro_areas_go_by_state():
    assert fd.parse_city('10 102nd Ave NE, Bellevue, WA 98004') == 'Seattle'
    assert fd.parse_city('500 Lincoln Ave, Bellevue, PA 15202') == 'Bellevue'
    assert fd.parse_city('110 S Braddock Ave, Edgewood, PA 15218') == 'Pittsburgh'
    assert fd.parse_city('578 Driggs Ave, Brooklyn, NY 11211') == 'New York'
