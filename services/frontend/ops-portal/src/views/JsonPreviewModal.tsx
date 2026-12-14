import { useState } from 'react';
import { Check, Copy, Eye, X } from 'lucide-react';

export interface JsonPreview {
  title: string;
  data: unknown;
}

/** A cell's JSON value, pretty-printed, with a copy button. */
export function JsonPreviewModal({ preview, onClose }: { preview: JsonPreview; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl space-y-3 p-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-blue-400" />
            <span className="font-bold text-sm text-slate-100 font-mono">
              {preview.title}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => copyText(JSON.stringify(preview.data, null, 2))}
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-xs font-semibold flex items-center gap-1 transition"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>Copy JSON</span>
            </button>
            <button
              onClick={() => onClose()}
              className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <pre className="p-4 bg-slate-950 rounded-xl border border-slate-800 font-mono text-xs text-emerald-400 max-h-[60vh] overflow-y-auto custom-scrollbar whitespace-pre-wrap">
          {JSON.stringify(preview.data, null, 2)}
        </pre>
      </div>
    </div>
  );
}
