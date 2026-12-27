'use client';

// Axis pieces shared by the swimlanes and the Personal Rating graph.

import { Tooltip } from '@chakra-ui/react';

export function BreakLabels({ breaks }) {
  return breaks.map((b, i) => (
    <Tooltip
      key={`brk-${i}`}
      label={`${b.count} empty years (${b.fromYear}–${b.toYear})`}
      hasArrow
      placement="top"
      openDelay={150}
    >
      <div className="tl-break-label" style={{ left: `${b.x}px`, width: `${b.width}px` }}>
        <span>//</span>
        <span>{b.count}y</span>
      </div>
    </Tooltip>
  ));
}

export function TimelineHeader({ timeScale, ticks }) {
  return (
    <div
      style={{
        width: `${timeScale.trackWidth}px`,
        position: 'relative',
        height: `${ticks.headerHeight + 10}px`,
      }}
    >
      {ticks.showYears && ticks.yearTicks.map((t, i) => (
        <span key={`y-${i}`} className="tl-tick tl-tick-year" style={{ left: `${t.x}px`, top: '6px' }}>
          {t.label}
        </span>
      ))}
      {ticks.showMonths && ticks.monthTicks.map((t, i) => (
        <span key={`m-${i}`} className="tl-tick" style={{ left: `${t.x}px`, top: ticks.showYears ? '22px' : '6px' }}>
          {t.label}
        </span>
      ))}
      <BreakLabels breaks={timeScale.breaks} />
    </div>
  );
}

export function YearGridlines({ yearLines }) {
  return yearLines.map((x, i) => (
    <div key={`yl-${i}`} className="tl-gridline tl-gridline-year" style={{ left: `${x}px` }} />
  ));
}

export function BreakColumns({ breaks }) {
  return breaks.map((b, i) => (
    <div key={`bc-${i}`} className="tl-break-column" style={{ left: `${b.x}px`, width: `${b.width}px` }} />
  ));
}
