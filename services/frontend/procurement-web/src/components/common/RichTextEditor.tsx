import React, { useEffect } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import { Bold, Italic, List, ListOrdered, RemoveFormatting, Underline } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

// Text colours a mail may use: the value goes into the mail, the class paints the swatch.
// Names: common.editor.color.<name>
const COLORS = [
  { name: 'Black', value: 'rgb(0, 0, 0)', swatch: 'bg-black' },
  { name: 'Red', value: 'rgb(192, 57, 43)', swatch: 'bg-rose-700' },
  { name: 'Blue', value: 'rgb(29, 78, 216)', swatch: 'bg-blue-700' },
  { name: 'Green', value: 'rgb(4, 120, 87)', swatch: 'bg-emerald-700' },
  { name: 'Grey', value: 'rgb(140, 140, 140)', swatch: 'bg-slate-400' },
];

interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (html: string) => void;
  disabled?: boolean;
  /** Short texts the user can put in at the cursor, e.g. mail placeholders. */
  inserts?: readonly string[];
  insertsLabel?: string;
}

const ToolButton: React.FC<{ label: string; active?: boolean; onClick: () => void; children: React.ReactNode }> = ({ label, active, onClick, children }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    aria-pressed={active}
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
    className={`h-6 w-6 inline-flex items-center justify-center rounded ${active ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
  >
    {children}
  </button>
);

const Toolbar: React.FC<{ editor: Editor }> = ({ editor }) => {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList') }),
  });
  const { t } = useLanguage();
  const run = () => editor.chain().focus();
  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 dark:border-slate-700 px-1 py-0.5">
      <ToolButton label={t('common.editor.bold')} active={s.bold} onClick={() => run().toggleBold().run()}><Bold className="w-3.5 h-3.5" /></ToolButton>
      <ToolButton label={t('common.editor.italic')} active={s.italic} onClick={() => run().toggleItalic().run()}><Italic className="w-3.5 h-3.5" /></ToolButton>
      <ToolButton label={t('common.editor.underline')} active={s.underline} onClick={() => run().toggleUnderline().run()}><Underline className="w-3.5 h-3.5" /></ToolButton>
      <ToolButton label={t('common.editor.bullets')} active={s.bullet} onClick={() => run().toggleBulletList().run()}><List className="w-3.5 h-3.5" /></ToolButton>
      <ToolButton label={t('common.editor.numbers')} active={s.ordered} onClick={() => run().toggleOrderedList().run()}><ListOrdered className="w-3.5 h-3.5" /></ToolButton>
      {COLORS.map((c) => (
        <button key={c.name} type="button" aria-label={t('common.editor.colorOf', { name: t(`common.editor.color.${c.name}`) })} title={t(`common.editor.color.${c.name}`)} onMouseDown={(e) => e.preventDefault()} onClick={() => run().setColor(c.value).run()} className={`h-4 w-4 mx-0.5 rounded-full border border-slate-300 ${c.swatch}`} />
      ))}
      <ToolButton label={t('common.editor.clear')} onClick={() => run().unsetAllMarks().clearNodes().run()}><RemoveFormatting className="w-3.5 h-3.5" /></ToolButton>
    </div>
  );
};

/** Formatted text (bold, italic, lists, colour) edited in place and given back as HTML. Runs offline. */
export const RichTextEditor: React.FC<Props> = ({ id, label, value, onChange, disabled = false, inserts, insertsLabel }) => {
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: false, codeBlock: false, code: false, blockquote: false, horizontalRule: false, link: false }), TextStyle, Color],
    content: value,
    editable: !disabled,
    editorProps: { attributes: { id, 'aria-label': label, role: 'textbox', 'aria-multiline': 'true', class: 'min-h-[10rem] px-2 py-1.5 outline-none prose-sm max-w-none [&_p]:my-0 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5' } },
    onUpdate: ({ editor: e }) => onChange(e.getHTML()),
  });
  // A value set from outside (Default button, another tab): load it without moving the cursor otherwise.
  useEffect(() => {
    if (editor && value !== editor.getHTML()) editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);
  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);
  if (!editor) return null;
  return (
    <div className={`rounded-lg border border-slate-300 dark:border-slate-700 bg-surface dark:bg-slate-900 text-[13px] ${disabled ? 'opacity-70' : ''}`}>
      {!disabled && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
      {!disabled && inserts && inserts.length > 0 && (
        <div className="flex flex-wrap gap-1 border-t border-slate-200 dark:border-slate-700 px-1.5 py-1" aria-label={insertsLabel}>
          {inserts.map((v) => (
            <button key={v} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().insertContent(v).run()} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[10px] hover:bg-indigo-100">
              {v}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
