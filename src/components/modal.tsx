'use client';

import { createContext, useCallback, useContext, useId, useRef, useState, type ReactNode } from 'react';
import { secondaryButtonClass } from './ui';

/**
 * Native `<dialog>` shell for add and edit forms. It generalizes the mechanics
 * of `ConfirmDialog` (showModal, labelled title, remount on close so a
 * cancelled form cannot leave stale errors behind) without deciding what the
 * body is: the caller passes a `Form` and its fields, and can put
 * `ModalCloseButton` next to the submit button.
 *
 * The dialog body remounts every time the dialog closes, so the next open
 * starts from the server-rendered defaults rather than the previous attempt.
 */
const ModalCloseContext = createContext<(() => void) | null>(null);

export function Modal({
  triggerLabel,
  triggerClassName,
  title,
  description,
  children,
  className = 'max-w-2xl',
}: {
  /** Text of the button that opens the dialog. */
  triggerLabel: string;
  triggerClassName?: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** Dialog width; defaults to `max-w-2xl`. */
  className?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [session, setSession] = useState(0);

  const open = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const close = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
  }, []);

  return (
    <>
      <button type="button" onClick={open} className={triggerClassName ?? secondaryButtonClass}>
        {triggerLabel}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onClose={() => setSession((value) => value + 1)}
        className={`w-full ${className} rounded-lg border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/40`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id={titleId} className="text-lg font-semibold tracking-tight">
              {title}
            </h2>
            {description ? <p className="mt-1 text-sm text-slate-600">{description}</p> : null}
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close dialog"
            className="rounded p-1 text-xl leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            ×
          </button>
        </header>
        <div key={session} className="max-h-[75vh] overflow-y-auto px-5 py-4">
          <ModalCloseContext.Provider value={close}>{children}</ModalCloseContext.Provider>
        </div>
      </dialog>
    </>
  );
}

/**
 * Cancel button for a form inside `Modal`. Renders nothing when used outside a
 * modal, so a page never grows a dead control by mistake.
 */
export function ModalCloseButton({
  children = 'Cancel',
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  const close = useContext(ModalCloseContext);
  if (!close) return null;
  return (
    <button type="button" onClick={close} className={className ?? secondaryButtonClass}>
      {children}
    </button>
  );
}
