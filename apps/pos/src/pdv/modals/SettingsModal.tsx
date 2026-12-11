import { useRef } from "react";

import { SettingsPanel } from "../../SettingsPanel";
import { useDialogOpen } from "./useDialogOpen";

type SettingsModalProps = {
  open: boolean;
  onClose: () => void;
};

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(
    dialogRef,
    open,
    onClose,
  );

  return (
    <dialog
      ref={dialogRef}
      className="pdv-dialog pdv-dialog--xl"
      onClose={onDialogClose}
      onCancel={onDialogCancel}
    >
      <header className="pdv-dialog__header">
        <h2>Configuração / A1</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Fechar
        </button>
      </header>
      <div className="pdv-settings-wrap">
        <SettingsPanel embedded />
      </div>
    </dialog>
  );
}
