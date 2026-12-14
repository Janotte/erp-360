import { useEffect, useRef, type RefObject } from "react";

/**
 * Sincroniza `open` com `<dialog showModal/close>` sem disparar onClose
 * quando o fechamento é só sincronização de prop (ex.: troca Menu → Suprimento).
 */
export function useDialogOpen(
  dialogRef: RefObject<HTMLDialogElement | null>,
  open: boolean,
  onClose: () => void,
): {
  onDialogClose: () => void;
  onDialogCancel: (event: { preventDefault: () => void }) => void;
} {
  const suppressCloseRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      // O evento `close` é assíncrono. A flag só pode cair no handler,
      // senão a troca Menu → outro modal chama onClose e fecha os dois.
      suppressCloseRef.current = true;
      dialog.close();
    }
  }, [dialogRef, open]);

  return {
    onDialogClose: () => {
      if (suppressCloseRef.current) {
        suppressCloseRef.current = false;
        return;
      }
      onCloseRef.current();
    },
    onDialogCancel: (event) => {
      event.preventDefault();
      onCloseRef.current();
    },
  };
}
