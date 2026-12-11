# Caixa NFC-e

O shell Tauri conversa com o runtime local pela porta `127.0.0.1:47831`.

## Desenvolvimento

Abra dois terminais e mantenha o runtime local separado do Tauri por enquanto:

```sh
pnpm --filter @erp-360/pos-local dev
pnpm --filter @erp-360/pos tauri dev
```

Defina `POS_VAULT_SECRET` com pelo menos 32 caracteres antes de iniciar o
`pos-local`. O sidecar ainda não é iniciado pelo Tauri.

## Windows prerequisites

Building the desktop application on Windows requires Visual Studio Build Tools
with the Visual C++ workload and the Microsoft Edge WebView2 Runtime.
