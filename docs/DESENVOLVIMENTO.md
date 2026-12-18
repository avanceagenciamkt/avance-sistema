# Rodar o sistema no computador

1. `npm install`
2. Copie `.env.example` para `.env.local` e gere o `BETTER_AUTH_SECRET` (o comando está no arquivo).
3. `npm run db:migrate` cria o banco local em `.data/pglite` (não vai para o Git).
4. `npm run dev` e abra http://localhost:3000

Verificações: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.

## Conta de teste (só no banco local)

- E-mail: `dono@teste.local`
- Senha: `senha-de-teste-123`
- Loja: Barbearia Teste (dono)

Segunda conta, para testar Pedidos:

- E-mail: `assados@teste.local`
- Senha: `senha-de-teste-123`
- Loja: Assados Teste (dono)

Terceira conta, criada para testar a importação do app antigo (Ajustes > Dados do app antigo):

- E-mail: `importacao@teste.local`
- Senha: `senha-de-teste-123`
- Loja: Barbearia Importada (dono), já com um backup de exemplo importado

Quarta conta, criada pelo convite da equipe (papel Equipe na AVANCE Agência, ligada ao profissional Léo Editor):

- E-mail: `equipe@teste.local`
- Senha: `senha-de-teste-123`

Para começar do zero, apague a pasta `.data` e rode `npm run db:migrate` de novo.

Para colocar o sistema no ar, siga [PUBLICACAO.md](PUBLICACAO.md).
