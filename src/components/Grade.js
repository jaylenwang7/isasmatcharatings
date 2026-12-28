import { describeGrade } from '../lib/places';
import { PenArrow, PenCircle, PenHanamaru } from './PenMarks';
import './Grade.css';

// Grades are shown in one of two ways:
// - Isa's pen, where she's grading one matcha: on its note, and with its photo (Grade, GradeText)
// - a bead in the tier's color, wherever grades are for comparing: the map, its key, and any list (GradeBead)

// The tier written in Isa's pen and circled, like a mark on a graded paper. S grades get a
// hanamaru, the flower a teacher draws on a perfect paper
export default function Grade({ grade, was, small }) {
  // At small sizes a hanamaru's petals fill in, so every small grade gets the plain circle
  const perfect = grade.startsWith('S') && !small;
  return (
    <span
      className={`grade${perfect ? ' grade--perfect' : ''}${small ? ' grade--small' : ''}`}
      role="img"
      aria-label={`Tier ${describeGrade({ grade, was })}`}
    >
      <span className="grade__mark" aria-hidden="true">
        {grade}
      </span>
      {perfect ? <PenHanamaru className="grade__circle" /> : <PenCircle className="grade__circle" />}
    </span>
  );
}

// A grade as the map shows it, so that a column of them can be read at a glance
export const GradeBead = ({ grade, tier = grade[0] }) => (
  <span className="grade-bead" data-tier={tier}>
    <span className="visually-hidden">grade </span>
    {grade}
  </span>
);

// A grade as plain writing, for scraps and cards: "A+", or "D→B" when she changed her mind
export function GradeText({ place }) {
  return (
    <span className="grade-text">
      {place.was && (
        <>
          <span className="grade-text__was">{place.was}</span>
          <PenArrow />
        </>
      )}
      {place.grade}
    </span>
  );
}
