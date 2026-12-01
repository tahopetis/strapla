'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { secondaryButtonClass } from './ui';

/**
 * Native `<dialog>` shell for add and edit forms. The caller passes a `Form`
 * and its fields and can put `ModalCloseButton` next to the submit button;
 * `ConfirmDialog` stays the narrow, always-mounted dialog for destructive
 * confirmations.
 *
 * The dialog is mounted only while it is open. That keeps the form out of the
 * DOM until the trigger is pressed, which is what makes a read-only page
 * genuinely form-free, and it remounts the body on every open so the next
 * attempt starts from the server-rendered defaults.
 */
const ModalCloseContext = createContext<(() => void) | null>(null);

export function Modal({
  triggerLabel,
  triggerClassName,
  title,
  description,
  notice,
  children,
  className = 'max-w-2xl',
}: {
  /** Text of the button that opens the dialog. */
  triggerLabel: string;
  triggerClassName?: string;
  title: string;
  description?: ReactNode;
  /** A callout between the header and the body, such as a closed-year banner. */
  notice?: ReactNode;
  children: ReactNode;
  /** Dialog width; defaults to `max-w-2xl`. */
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName ?? secondaryButtonClass}>
        {triggerLabel}
      </button>
      {open ? (
        <ModalDialog
          title={title}
          description={description}
          notice={notice}
          onClose={close}
          className={className}
        >
          {children}
        </ModalDialog>
      ) : null}
    </>
  );
}

function ModalDialog({
  title,
  description,
  notice,
  onClose,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  notice?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  className: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // `close()` returns the dialog to the closed state and fires `onClose`, so
  // every exit (Esc, the close control, a cancel button) takes one path.
  const close = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    else onClose();
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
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
      {notice ? (
        <div className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900">
          {notice}
        </div>
      ) : null}
      <div className="max-h-[75vh] overflow-y-auto px-5 py-4">
        <ModalCloseContext.Provider value={close}>{children}</ModalCloseContext.Provider>
      </div>
    </dialog>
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
