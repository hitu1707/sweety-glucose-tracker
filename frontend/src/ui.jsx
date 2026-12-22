import { useEffect, useId, useRef } from 'react';
import { AlertCircle, Droplet, X } from 'lucide-react';

export function Brand() {
  return (
    <div className="brand" aria-label="Sweety">
      <span className="brand-mark"><Droplet aria-hidden="true" size={22} strokeWidth={2.6} /></span>
      <span>Sweety</span>
    </div>
  );
}

export function ErrorMessage({ error, id }) {
  return error && (
    <div className="alert alert-error" role="alert" id={id}>
      <AlertCircle size={17} aria-hidden="true" />
      <span>
        {error.message}
        {error.status >= 500 && error.correlationId && <small className="error-reference">Reference {error.correlationId}</small>}
      </span>
    </div>
  );
}

export function Dialog({ title, description, onClose, busy, children }) {
  const ref = useRef(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const element = ref.current;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="dialog-header">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-button" onClick={onClose} disabled={busy} aria-label="Close dialog">
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      {description && <p className="dialog-description" id={descriptionId}>{description}</p>}
      {children}
    </dialog>
  );
}
