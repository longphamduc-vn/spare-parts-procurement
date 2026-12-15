import React from 'react';
import { PageToolbar } from '../common/PageToolbar';
import type { SectionTabs } from './sectionTabs';

/** A Settings section whose body has its own header and buttons: the section tabs, then the body. */
export const SectionPage: React.FC<{ sections: SectionTabs; children: React.ReactNode }> = ({ sections, children }) => (
  <div className="space-y-4 w-full max-w-full text-xs">
    <PageToolbar tabs={sections.tabs} active={sections.active} onChange={sections.onChange} ariaLabel={sections.ariaLabel} />
    {children}
  </div>
);
