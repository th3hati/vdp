import React from 'react';

interface OsdProps {
  message: string | null;
}

export const Osd: React.FC<OsdProps> = React.memo(({ message }) => {
  if (!message) return null;
  return <div className="vdp-osd-pill">{message}</div>;
});
