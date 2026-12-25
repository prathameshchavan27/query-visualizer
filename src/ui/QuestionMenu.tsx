import { OWN_QUERY, questionGroups, questions, type Question } from "./questions";

interface Props {
  sql: string;
  onPick: (question: Pick<Question, "sql">) => void;
}

const OWN = "own";

/** The menu follows the query box, so changing the query selects "my own". */
export function QuestionMenu({ sql, onPick }: Props) {
  const selected = questions.findIndex((question) => question.sql === sql);
  return (
    <div className="question">
      <label htmlFor="question">What do you want to see?</label>
      <select
        id="question"
        value={selected === -1 ? OWN : selected}
        onChange={({ target }) =>
          onPick(target.value === OWN ? { sql: OWN_QUERY } : questions[Number(target.value)]!)
        }
      >
        {questionGroups.map(({ name, questions: group }) => (
          <optgroup key={name} label={name}>
            {group.map((question) => (
              <option key={question.sql} value={questions.indexOf(question)}>{question.label}</option>
            ))}
          </optgroup>
        ))}
        <option value={OWN}>Write my own query</option>
      </select>
    </div>
  );
}
