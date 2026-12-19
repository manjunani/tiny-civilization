import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { detentAngle, detentAtAngle, pointerAngle, stepDetent, type Detent } from "./dialDetents";

interface SpeedDialProps {
  detents: readonly Detent[];
  index: number;
  disabled: boolean;
  onChange(index: number): void;
}

export function SpeedDial({ detents, index, disabled, onChange }: SpeedDialProps) {
  const knobRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const count = detents.length;
  const current = detents[index] ?? detents[0];

  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const knob = knobRef.current;
    if (!knob) return;
    const rect = knob.getBoundingClientRect();
    const angle = pointerAngle(rect.left + rect.width / 2, rect.top + rect.height / 2, event.clientX, event.clientY);
    const next = detentAtAngle(angle, count);
    if (next !== index) onChange(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next = index;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") next = stepDetent(index, 1, count);
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = stepDetent(index, -1, count);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = count - 1;
    else return;
    event.preventDefault();
    if (next !== index) onChange(next);
  };

  return (
    <div className="tabletop-dial glass">
      <div
        ref={knobRef}
        className="tabletop-dial__knob"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="Speed dial"
        aria-valuemin={0}
        aria-valuemax={count - 1}
        aria-valuenow={index}
        aria-valuetext={current?.label ?? ""}
        aria-disabled={disabled}
        onKeyDown={disabled ? undefined : onKeyDown}
        onPointerDown={(event) => {
          if (disabled) return;
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          fromPointer(event);
        }}
        onPointerMove={(event) => {
          if (dragging.current) fromPointer(event);
        }}
        onPointerUp={(event) => {
          dragging.current = false;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        }}
      >
        {detents.map((detent, position) => (
          <span
            key={detent.label}
            className="tabletop-dial__tick"
            data-active={position === index}
            style={{ transform: `rotate(${detentAngle(position, count)}deg)` }}
          />
        ))}
        <span className="tabletop-dial__pointer" style={{ transform: `rotate(${detentAngle(index, count)}deg)` }} />
      </div>
      <span className="tabletop-dial__label">{current?.label}</span>
    </div>
  );
}
