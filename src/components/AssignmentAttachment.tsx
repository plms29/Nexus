'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslate } from '@/lib/i18n';
import { NOVEMBER_DEMO_BUCKET } from '@/lib/november-demo';
import { supabase } from '@/lib/supabase';

export function AssignmentDocument({ path, title, onClose }: { path: string; title: string; onClose: () => void }) {
  const tr = useTranslate();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [links, setLinks] = useState<{ pdf?: string; source?: string }>();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const storage = supabase.storage.from(NOVEMBER_DEMO_BUCKET);
    let cancelled = false;
    void Promise.allSettled([
      storage.createSignedUrl(path.replace(/\.tex$/, '.pdf'), 3600),
      storage.createSignedUrl(path, 3600, { download: true }),
    ]).then(([pdf, source]) => {
      if (!cancelled) setLinks({
        pdf: pdf.status === 'fulfilled' ? pdf.value.data?.signedUrl : undefined,
        source: source.status === 'fulfilled' ? source.value.data?.signedUrl : undefined,
      });
    });
    return () => { cancelled = true; };
  }, [path]);

  return <dialog ref={dialog} aria-labelledby={id} onCancel={event => {
    event.preventDefault();
    onClose();
  }} className="fixed inset-0 m-auto w-[min(58rem,94vw)] max-h-[90dvh] overflow-auto rounded-2xl bg-white text-slate-900 shadow-xl backdrop:bg-slate-900/60">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <h2 id={id} className="font-bold">{tr(title)}</h2>
      <div className="flex flex-wrap items-center gap-x-4 text-sm">
        {links?.pdf && <a className="py-2 font-semibold text-blue-700 underline" href={links.pdf} target="_blank" rel="noreferrer">{tr('Mở PDF')}</a>}
        {links?.source && <a className="py-2 font-semibold text-blue-700 underline" href={links.source}>{tr('Tải đề bài')} (.tex)</a>}
        <button type="button" onClick={onClose} className="min-h-11 rounded-lg border px-3 font-semibold">{tr('Đóng')}</button>
      </div>
    </header>
    {links?.pdf
      ? <iframe title={tr(title)} src={links.pdf} className="block h-[70dvh] w-full bg-slate-100" />
      : <p role="status" className="p-5 text-sm">{tr(links ? 'Không mở được bản xem trước PDF.' : 'Đang tải đề bài…')}</p>}
  </dialog>;
}

export function AssignmentAttachment({ path, title }: { path: string; title: string }) {
  const tr = useTranslate();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="min-h-11 font-semibold text-blue-700 underline" onClick={() => setOpen(true)}>
      {tr('Xem đề bài')}
    </button>
    {open && <AssignmentDocument key={path} path={path} title={title} onClose={() => setOpen(false)} />}
  </>;
}
