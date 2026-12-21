import React from 'react';

interface BrandMarkProps {
  className?: string;
}

/**
 * Concept 2 (Auto-Sync Gear): dual sync arcs orbiting a hexagonal spare-part core,
 * representing automated task orchestration and spare-parts procurement from legacy EMS.
 * Colours are Tailwind classes (frontend-ui.md): the gradient stops take theirs through currentColor.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ className = 'w-10 h-10' }) => (
  <svg
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="emsAutoOpsBg" x1="2" y1="38" x2="38" y2="2" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="currentColor" className="text-blue-600" />
        <stop offset="100%" stopColor="currentColor" className="text-indigo-600" />
      </linearGradient>
    </defs>

    <rect width="40" height="40" rx="11" fill="url(#emsAutoOpsBg)" />

    {/* Top-right sync arc + arrowhead */}
    <path
      d="M11.5 16.5A9.5 9.5 0 0 1 27.2 12.8"
      className="stroke-white"
      strokeWidth="2.4"
      strokeLinecap="round"
    />
    <path
      d="M27.8 9.6L28.5 13.8L24.3 13.9"
      className="stroke-white"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Bottom-left sync arc + arrowhead */}
    <path
      d="M28.5 23.5A9.5 9.5 0 0 1 12.8 27.2"
      className="stroke-white"
      strokeWidth="2.4"
      strokeLinecap="round"
    />
    <path
      d="M12.2 30.4L11.5 26.2L15.7 26.1"
      className="stroke-white"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Hexagonal spare-part / nut core */}
    <path
      d="M20 14.2L25 17.1V22.9L20 25.8L15 22.9V17.1L20 14.2Z"
      className="stroke-white"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <circle cx="20" cy="20" r="2.1" className="fill-cyan-400" />
  </svg>
);

interface BrandLogoProps {
  collapsed?: boolean;
  title?: string;
  subtitle?: string;
}

/** Full brand lockup used in the sidebar header and auth screens. */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  collapsed = false,
  title = 'EMS AutoOps',
  subtitle = 'EMS Automation',
}) => (
  <div className={`flex items-center min-w-0 ${collapsed ? 'justify-center' : 'gap-3 flex-1'}`}>
    <BrandMark className="w-10 h-10 shadow-sm rounded-[11px]" />
    {!collapsed && (
      <div className="min-w-0 flex-1">
        <span className="font-bold text-sm text-slate-900 dark:text-slate-100 tracking-tight block truncate">
          {title}
        </span>
        <span className="text-[10px] uppercase font-bold text-blue-600 dark:text-blue-400 block tracking-wider truncate">
          {subtitle}
        </span>
      </div>
    )}
  </div>
);
