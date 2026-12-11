import { useEffect, useRef, useState } from "react";

import { pafInfo, type PafInfo } from "../localApi";
import { useDialogOpen } from "./useDialogOpen";

type PafInfoModalProps = {
  open: boolean;
  onClose: () => void;
};

export function PafInfoModal({ open, onClose }: PafInfoModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(
    dialogRef,
    open,
    onClose,
  );
  const [info, setInfo] = useState<PafInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    void pafInfo()
      .then((data) => {
        if (!cancelled) {
          setInfo(data);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setInfo(null);
          setError(
            err instanceof Error
              ? err.message
              : "Não foi possível carregar as informações do PAF.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="pdv-dialog pdv-dialog--wide"
      onClose={onDialogClose}
      onCancel={onDialogCancel}
    >
      <header className="pdv-dialog__header">
        <h2>Informações do PAF-NFC-e</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Fechar
        </button>
      </header>

      {loading ? <p className="pdv-dialog__hint">Carregando…</p> : null}
      {error ? <p className="pdv-dialog__error">{error}</p> : null}

      {info ? (
        <div className="pdv-paf">
          <section>
            <h3>Empresa desenvolvedora</h3>
            <dl>
              <div>
                <dt>CNPJ</dt>
                <dd>{info.developer.cnpj}</dd>
              </div>
              <div>
                <dt>Razão social</dt>
                <dd>{info.developer.legalName}</dd>
              </div>
              <div>
                <dt>Endereço</dt>
                <dd>{info.developer.address}</dd>
              </div>
              <div>
                <dt>Telefone</dt>
                <dd>{info.developer.phone}</dd>
              </div>
              <div>
                <dt>Contato</dt>
                <dd>{info.developer.contact}</dd>
              </div>
            </dl>
          </section>

          <section>
            <h3>PAF-NFC-e</h3>
            <dl>
              <div>
                <dt>Nome comercial</dt>
                <dd>{info.paf.commercialName}</dd>
              </div>
              <div>
                <dt>Versão</dt>
                <dd>{info.paf.version}</dd>
              </div>
            </dl>
          </section>

          <section>
            <h3>Arquitetura</h3>
            <dl>
              <div>
                <dt>Sistema de gestão</dt>
                <dd>{info.architecture.managementStorageType}</dd>
              </div>
              <div>
                <dt>Armazenamento PAF</dt>
                <dd>{info.architecture.pafStorageType}</dd>
              </div>
              <div>
                <dt>Execução</dt>
                <dd>{info.architecture.pafExecution}</dd>
              </div>
            </dl>
          </section>
        </div>
      ) : null}
    </dialog>
  );
}
