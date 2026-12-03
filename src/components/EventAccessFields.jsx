import { VISIBILITY } from '../services/events';

// "Who can see this event" and the optional capacity, used by the create and edit event forms.
export default function EventAccessFields({ value, onChange }) {
  return (
    <div className="event-access-fields">
      <fieldset className="event-visibility">
        <legend>Who can see this event</legend>
        <label>
          <input
            type="radio"
            name={`vis-${value.id || 'new'}`}
            checked={value.visibility !== VISIBILITY.MEMBERS}
            onChange={() => onChange({ visibility: VISIBILITY.PUBLIC })}
          />
          <span>
            <b>Public</b> - anyone on campus can see it and RSVP
          </span>
        </label>
        <label>
          <input
            type="radio"
            name={`vis-${value.id || 'new'}`}
            checked={value.visibility === VISIBILITY.MEMBERS}
            onChange={() => onChange({ visibility: VISIBILITY.MEMBERS })}
          />
          <span>
            <b>Members only</b> - only this club's members can see it and RSVP
          </span>
        </label>
      </fieldset>
      <label className="event-capacity">
        <span>Spots (optional)</span>
        <input
          type="number"
          min="1"
          max="5000"
          inputMode="numeric"
          placeholder="No limit"
          value={value.capacity || ''}
          onChange={(e) => onChange({ capacity: e.target.value })}
        />
        <small className="pw-sub">When it fills up, people can join a waitlist and move up if someone cancels.</small>
      </label>
    </div>
  );
}
