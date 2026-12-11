/** Abre a DANFE HTML em janela imprimível. */
export function openDanfePreview(html: string): void {
  // Sem noopener/noreferrer: esses features anulam o handle e impedem document.write/print.
  const win = window.open("", "nfce-danfe", "width=420,height=720");
  if (!win) {
    throw new Error(
      "Pop-up bloqueado. Permita janelas para visualizar a DANFE.",
    );
  }

  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();

  window.setTimeout(() => {
    try {
      win.print();
    } catch {
      // Preview permanece aberto se a impressão falhar.
    }
  }, 250);
}
