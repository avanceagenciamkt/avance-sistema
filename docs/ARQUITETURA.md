# AVANCE Sistema — Arquitetura

Sistema de gestão para pequenos comércios (barbearia, salão, assados), vendido por mensalidade pela AVANCE.
Substitui o protótipo "Cartão Fidelidade · AVANCE" (Fase 1), que serve só como referência de telas e regras.

Referências:
- Escopo da Fase 2: https://claude.ai/artifact/72MSGugwRwXpcHevZHfm1Z
- Checkup do protótipo: https://claude.ai/artifact/Mm7ra2Z65p5fyKG3DdtM8w

## Princípios

1. **Dado é sagrado.** Nada se perde em silêncio. Toda falha de gravação aparece para o usuário.
2. **Uma fonte de verdade por assunto.** Venda é venda, cliente é cliente. Relatórios leem das vendas.
3. **Dinheiro em centavos (inteiros).** Nunca `float` para valores.
4. **Relações por ID, nunca por nome.**
5. **Toda consulta é filtrada pela loja.** O isolamento entre lojas é garantido no servidor e coberto por testes.
6. **Ações sensíveis deixam rastro.** Estorno, exclusão, sangria, fechamento de caixa e mudança de permissões vão para o registro de auditoria.
7. **Sem dependência de um fornecedor só.** Banco é Postgres padrão; login roda no nosso servidor.

## Tecnologia

| Camada | Escolha | Motivo |
| --- | --- | --- |
| Aplicação | Next.js 16 (App Router), React 19, TypeScript | Telas e servidor no mesmo projeto |
| Estilo | Tailwind CSS 4 + design system próprio (`src/ui`) | Visual consistente e sóbrio |
| Banco | PostgreSQL | Padrão de mercado, roda em qualquer provedor |
| Acesso ao banco | Drizzle ORM + migrações versionadas | Tipos seguros e migrações controladas |
| Banco local | PGlite (Postgres embutido, sem Docker) | Desenvolver sem conta e sem instalar nada |
| Banco em produção | Supabase ou Neon (plano gratuito no início) | Postgres gerenciado |
| Login | Better Auth (e-mail e senha, sessões no nosso banco) | Funciona local e em produção, sem lock-in |
| Validação | Zod | Toda entrada do usuário validada no servidor |
| Testes | Vitest (regras de negócio) + Playwright (fluxos) | Contas de dinheiro e isolamento testados |
| Hospedagem | A decidir na Etapa A (Cloudflare com OpenNext é candidata gratuita) | Plano gratuito com uso comercial |

## Modelo de dados (Etapa A)

- `stores` — loja: nome, segmento, configurações, plano, situação.
- `users` / `memberships` — pessoa e seu papel em cada loja (`owner`, `manager`, `staff`).
- `customers` — nome, telefone, aniversário, foto, consentimento, carimbos atuais, data de exclusão lógica.
- `services` — serviços ou itens do cardápio, com preço em centavos e duração.
- `sales` + `sale_items` — fonte única do faturamento: data, cliente, profissional, forma de pagamento, caixa.
- `loyalty_events` — cada carimbo (+1), resgate (−total) e devolução por estorno (−1), ligado à venda e a quem fez. `customers.stamps` guarda o saldo atual, sempre alterado na mesma transação.
- Regra do cartão fica na loja (`loyalty_enabled`, `loyalty_total`, `loyalty_reward`).
- `professionals` — quem atende (sem login próprio). Cada um é uma coluna na Agenda; a venda guarda `professional_id`.
- `appointments` — horário com cliente, serviço (nome e preço copiados no momento), profissional, início e fim.
  Situações: agendado → confirmado → concluído, ou faltou / cancelado (esses dois liberam o horário).
  Conflito: mesmo profissional com horários sobrepostos é recusado; a gravação trava a linha da loja para que
  dois atendentes não marquem o mesmo horário ao mesmo tempo. Concluir gera a venda com a data e hora do
  agendamento, o profissional e o carimbo, tudo na mesma transação; só vale para hoje ou dias anteriores.
- `orders` + `order_items` — pedidos de retirada ou entrega, com data e hora. Preço dos itens vem do cadastro
  (nunca do navegador); entrega exige endereço e pode ter taxa. Situações: recebido → em preparo → pronto →
  entregue, ou cancelado. Entregar gera a venda com os itens e a taxa ("Taxa de entrega") como linhas.
- `sale_items.position` / `order_items.position` guardam a ordem em que os itens foram lançados.
- `cash_sessions` + `cash_movements` — caixa por turno: abertura, sangria, suprimento, fechamento.
  No máximo um turno aberto por loja. Cada venda guarda o turno aberto no momento (`sales.cash_session_id`).
  Esperado = troco inicial + vendas em dinheiro − estornos + suprimentos − sangrias; fica gravado no fechamento
  junto com o contado e a diferença. Quem não vê relatórios fecha "às cegas" (não vê o esperado).
- `expenses` — despesas e contas a pagar (categoria, valor, vencimento, data de pagamento). Contam no mês do
  vencimento. "Repetir todo mês" cria uma linha por mês (31/01 vira 28/02). Excluir é lógico e auditado,
  assim como desfazer um pagamento. Comissão (`category = 'comissao'`) só nasce pelo cálculo: percentual do
  profissional (`professionals.commission_percent`) × vendas do mês com ele; uma por profissional e mês.
- Resultado do mês (Finanças) = faturamento (vendas concluídas) − despesas com vencimento no mês, pagas ou não.
- Painel: números do mês no fuso da loja (vendas, ticket, clientes, faturamento por dia, formas de pagamento,
  mais vendidos, por profissional). No mês corrente compara com o mesmo trecho do mês anterior. Lista quem
  tem brinde liberado, quem sumiu há mais de 45 dias e os aniversariantes; o atalho do WhatsApp só aparece
  para quem aceitou receber mensagens.
- `store_billing` + `store_payments` — mensalidade do próprio sistema. Registrar um pagamento anda o vencimento e
  reativa a loja suspensa que ficou em dia. A suspensão é sempre manual. Administra quem é sócio da primeira agência
  criada (a loja da AVANCE) **e** está em `AGENCIA_EMAILS`; se trocar o e-mail de login, atualize a variável também.
- `audit_log` — quem, o quê, quando, valores antes e depois.

Importação do protótipo (`src/server/import.ts`, tela em Ajustes > Importar backup): lê o `.json` exportado pelo
app antigo, mostra uma prévia com o que entra e o que fica de fora, e grava tudo numa transação. Só numa loja sem
movimento, para não duplicar. Cada atendimento com valor do histórico vira uma venda (horários e pedidos entram sem
gerar venda de novo); contas a pagar, pagamentos da equipe e insumos viram `expenses`; caixas fechados viram turnos.
Fotos, logo, cores, PIN, contas a receber e salário fixo não são trazidos. Os clientes entram sem consentimento de
mensagens (LGPD). O navegador tira as imagens do arquivo antes de enviar; o limite do envio é 8 MB.

Todas as tabelas de loja têm `store_id`, `created_at`, `updated_at`.

## Estrutura de pastas

```
src/
  app/            rotas (telas) do Next.js
  server/         regras de negócio e acesso ao banco (só roda no servidor)
    db/           esquema Drizzle e conexão
    auth/         login e sessões
  ui/             componentes do design system
  lib/            utilitários (dinheiro, datas, telefone)
docs/             documentação do projeto
```

## Ordem de construção (Etapa A)

1. Base: design system, banco local, login, loja e papéis.
2. Balcão, cartão fidelidade, clientes (criar, editar, excluir, buscar).
3. Caixa.
4. Agenda (barbearia, salão) e Pedidos (assados).
5. Painel e Finanças.
6. Importação dos backups do protótipo.
7. Publicação: banco gerenciado, hospedagem, domínio, backup diário.
