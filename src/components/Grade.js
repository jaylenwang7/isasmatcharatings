import { PenCircle, PenHanamaru } from './PenMarks';
import './Grade.css';

// The tier written in Isa's pen and circled, like a mark on a graded paper. S grades get a
// hanamaru, the flower a teacher draws on a perfect paper
export default function Grade({ grade, small }) {
  // At small sizes a hanamaru's petals fill in, so every small grade gets the plain circle
  const perfect = grade.startsWith('S') && !small;
  return (
    <span className={`grade${perfect ? ' grade--perfect' : ''}${small ? ' grade--small' : ''}`} role="img" aria-label={`Tier ${grade}`}>
      <span className="grade__mark" aria-hidden="true">
        {grade}
      </span>
      {perfect ? <PenHanamaru className="grade__circle" /> : <PenCircle className="grade__circle" />}
    </span>
  );
}
