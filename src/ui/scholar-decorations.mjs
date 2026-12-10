import { createElement } from 'react';
import '../../public/scholar-motion.js';

/** Place inside a positioned avatar, alongside its separate portrait or initials. */
export function ScholarDecoration({ artwork, motion = true, className = '' }) {
  return createElement('scholar-decoration', {
    artwork,
    motion: motion ? '' : undefined,
    class: ['scholar-frame-art', className].filter(Boolean).join(' '),
    'aria-hidden': 'true',
  });
}

const frame = artwork => function ScholarFrame(props) {
  return createElement(ScholarDecoration, { ...props, artwork });
};

export const BronzeScholar = frame('bronze');
export const SilverExplorer = frame('silver');
export const GoldenReformist = frame('gold');
export const EmeraldPatriot = frame('emerald');
export const RoyalScholar = frame('royal');
export const RizLifeConqueror = frame('conqueror');
