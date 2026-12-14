import React, { useState } from 'react';
import type { NexacroItemInfo } from '../../data/nexacroItems';
import { ArrowRightLeft, CircleDot, Disc, Layers, Package, Target, Workflow, Zap, ZoomIn } from 'lucide-react';

// Helper to determine category icon and styling
export const getCategoryVisual = (group: string) => {
  const g = (group || '').toLowerCase();
  if (g.includes('hose') || g.includes('tube')) {
    return {
      label: 'Hose/Tube',
      color: 'text-sky-600 bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800',
      badgeColor: 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200',
      icon: Disc
    };
  }
  if (g.includes('sensor') || g.includes('switch') || g.includes('vision')) {
    return {
      label: 'Sensor/Vision',
      color: 'text-cyan-600 bg-cyan-50 dark:bg-cyan-950/60 border-cyan-200 dark:border-cyan-800',
      badgeColor: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900/60 dark:text-cyan-200',
      icon: Target
    };
  }
  if (g.includes('valve')) {
    return {
      label: 'Valve',
      color: 'text-violet-600 bg-violet-50 dark:bg-violet-950/60 border-violet-200 dark:border-violet-800',
      badgeColor: 'bg-violet-100 text-violet-800 dark:bg-violet-900/60 dark:text-violet-200',
      icon: ArrowRightLeft
    };
  }
  if (g.includes('cylinder') || g.includes('shaft')) {
    return {
      label: 'Cylinder/Shaft',
      color: 'text-blue-600 bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800',
      badgeColor: 'bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200',
      icon: Layers
    };
  }
  if (g.includes('vacuum') || g.includes('pad')) {
    return {
      label: 'Vacuum Pad',
      color: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 dark:text-emerald-400',
      badgeColor: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200',
      icon: CircleDot
    };
  }
  if (g.includes('robot')) {
    return {
      label: 'ATM Robot',
      color: 'text-amber-700 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 dark:text-amber-400',
      badgeColor: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200',
      icon: Workflow
    };
  }
  if (g.includes('power') || g.includes('lamp') || g.includes('light')) {
    return {
      label: 'Power/Optics',
      color: 'text-slate-600 bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700 dark:text-slate-300',
      badgeColor: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
      icon: Zap
    };
  }
  return {
    label: 'Module Part',
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800',
    badgeColor: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200',
    icon: Package
  };
};

// Component Thumbnail in table cell
export const ComponentThumbnail: React.FC<{
  item: NexacroItemInfo;
  onPreview?: (item: NexacroItemInfo) => void;
  size?: 'sm' | 'md';
}> = ({ item, onPreview, size = 'md' }) => {
  const [imgError, setImgError] = useState(false);
  const visual = getCategoryVisual(item.catalog_group);
  const IconComp = visual.icon;

  return (
    <div
      onClick={(e) => {
        if (!onPreview) return;
        e.stopPropagation();
        onPreview(item);
      }}
      className={`relative group/thumb ${onPreview ? 'cursor-pointer' : ''} ${size === 'sm' ? 'w-8 h-8' : 'w-10 h-10'} rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center shrink-0 shadow-xs hover:border-blue-500 hover:ring-2 hover:ring-blue-500/20 transition-all mx-auto`}
      title={onPreview ? `Click to preview image & CAD schematic for ${item.item_code}` : item.item_code}
    >
      {item.image_url && !imgError ? (
        <img
          src={item.image_url}
          alt={item.item_code}
          onError={() => setImgError(true)}
          className="w-full h-full object-contain"
        />
      ) : (
        <div className={`w-full h-full flex flex-col items-center justify-center ${visual.color}`}>
          <IconComp className="w-4 h-4" />
        </div>
      )}
      {onPreview && <div className="absolute inset-0 bg-slate-900/50 opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center transition-opacity text-white backdrop-blur-[0.5px]">
        <ZoomIn className="w-3.5 h-3.5" />
      </div>}
    </div>
  );
};
