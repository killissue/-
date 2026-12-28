import { ROUTE_TRACK_COPY, type RouteTrack } from "./route-track";
import "./route-decision.css";

export function RouteDecisionCard({
  value,
  onChange,
  disabled = false,
}: {
  value: RouteTrack;
  onChange: (track: RouteTrack) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="route-decision-card" disabled={disabled}>
      <legend>制作路线</legend>
      <p>先选这次要走的通道。之后仍可改，不会改写已保存的项目数据。</p>
      <div className="route-decision-options">
        {(["lightweight", "full-studio"] as const).map(track => (
          <label key={track} className="route-decision-option" data-active={value === track || undefined}>
            <input
              type="radio"
              name="route_track"
              checked={value === track}
              onChange={() => onChange(track)}
            />
            <strong>{ROUTE_TRACK_COPY[track].title}</strong>
            <small>{ROUTE_TRACK_COPY[track].detail}</small>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
