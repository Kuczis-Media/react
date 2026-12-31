import React, { useLayoutEffect, useRef } from 'react';

export function ScoredAnswer({ question, value, change, disabled }) {
  const host = useRef(null);
  useLayoutEffect(() => window.ChemScored.mount(host.current,question,value,change,disabled));
  return <div ref={host} />;
}
