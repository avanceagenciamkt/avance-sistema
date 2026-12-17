# Publicar o sistema na internet

Tudo em planos gratuitos que permitem uso comercial:

| Peça | Serviço | Para quê |
|---|---|---|
| Código | **GitHub** (repositório privado) | Guarda o código e roda o backup diário |
| Banco de dados | **Neon** (Postgres) | Guarda os dados das lojas |
| Hospedagem | **Netlify** | Coloca o sistema no ar, com HTTPS |
| Domínio | Netlify (grátis: `nome.netlify.app`) ou um domínio seu | Endereço que as lojas acessam |

Cada conta é criada por você, com seu e-mail. Nenhuma senha passa por mim nem fica no código.

## Limites do plano gratuito (conferidos em dezembro de 2026)

- **Netlify Free:** 300 créditos por mês, com **trava**. Se acabarem, o site fica fora do ar até o
  mês seguinte (ou até você mudar de plano). Cada publicação de versão nova gasta 15 créditos;
  o uso das lojas gasta o resto (acessos, processamento, tráfego). Estimativa: dá para a fase
  piloto, com algumas lojas. A Netlify avisa por e-mail em 50%, 75% e 90%: **ao receber o aviso
  de 75%, mude para um plano pago**, que a mensalidade das lojas cobre.
- **Neon Free:** 1 GB de dados por projeto e 100 horas de processamento por mês. Sobra para
  dezenas de lojas. Se lotar, o banco para de aceitar gravações: acompanhe o painel do Neon.
- **GitHub Free:** repositório privado e 2.000 minutos por mês de automações. O backup diário usa
  cerca de 2 minutos por dia.

## 1. Banco de dados (Neon)

1. Crie a conta em https://neon.com (pode entrar com a conta do GitHub).
2. **Create project**:
   - Nome: `avance-sistema`
   - Região: **AWS US East 2 (Ohio)**. É a mesma região padrão dos servidores da Netlify. Banco e
     servidor longe um do outro deixam cada tela mais lenta.
3. No painel do projeto, clique em **Connect** e copie dois endereços:
   - com **Connection pooling** ligado (o endereço tem `-pooler`): será o `DATABASE_URL`;
   - com **Connection pooling** desligado: será o `DATABASE_URL_UNPOOLED`.

Guarde os dois num lugar seguro (um gerenciador de senhas). Eles dão acesso total aos dados.

## 2. Código (GitHub)

1. Crie a conta em https://github.com, se ainda não tiver.
2. **New repository**: nome `avance-sistema`, **Private**, sem README (o projeto já tem um).
3. Me avise quando criar. Eu ligo esta pasta ao repositório e envio o código. Você só autoriza o
   acesso pela tela do GitHub.

Os arquivos `.env.local` e a pasta `.data/` (banco de teste) **não** vão para o GitHub: o
`.gitignore` já impede.

## 3. Hospedagem (Netlify)

1. Crie a conta em https://netlify.com usando **Sign up with GitHub**.
2. **Add new project > Import an existing project > GitHub** e escolha `avance-sistema`.
3. A Netlify lê o arquivo `netlify.toml` do projeto. Não mude o comando de build.
4. Antes de publicar, abra **Environment variables** e crie:

   | Variável | Valor |
   |---|---|
   | `DATABASE_URL` | endereço do Neon **com** `-pooler` |
   | `DATABASE_URL_UNPOOLED` | endereço do Neon **sem** `-pooler` |
   | `BETTER_AUTH_SECRET` | um segredo **novo**, diferente do de teste (comando abaixo) |
   | `BETTER_AUTH_URL` | o endereço do site, ex.: `https://avance-sistema.netlify.app` |

   Para gerar o segredo, rode no seu computador:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

   Marque as variáveis do banco e o segredo como **secret** (Contains secret values).
5. **Deploy**. A publicação primeiro aplica as migrações (cria as tabelas no Neon) e depois gera o
   site. Se a migração falhar, a versão nova não entra no ar e a anterior continua funcionando.
6. Em **Project configuration > Build & deploy > Functions region**, confira que a região é
   **US East (Ohio) us-east-2**, a mesma do banco. Se a Netlify não deixar escolher, a padrão já é essa.
7. Em **Project configuration > Change project name**, escolha o nome do endereço
   (`nome.netlify.app`) e atualize `BETTER_AUTH_URL` com ele. Publique de novo
   (**Deploys > Trigger deploy**).

Prévias de mudanças (deploy previews e branch deploys) ficam **desligadas** no `netlify.toml`:
elas usariam o banco de produção.

### Domínio próprio (opcional)

Em **Domain management > Add a domain**, siga as instruções da Netlify (o HTTPS é automático e
grátis). Depois troque `BETTER_AUTH_URL` pelo endereço novo e publique de novo. O domínio em si
é pago, no Registro.br (cerca de R$ 40 por ano para `.com.br`).

## 4. Primeiro acesso

1. Abra o endereço e crie a sua conta em **Criar conta**: será a dona da primeira loja.
2. Para trazer os dados do app antigo: **Ajustes > Dados do app antigo > Importar backup**.

As contas de teste (`@teste.local`) existem só no banco do seu computador e não vão para a
produção.

## 5. Backup diário

O arquivo `.github/workflows/backup.yml` copia o banco todo dia às 03:00 (Brasília),
criptografa a cópia e a guarda por 30 dias no GitHub.

Para ligar o backup, no repositório do GitHub abra **Settings > Secrets and variables > Actions >
New repository secret** e crie:

| Segredo | Valor |
|---|---|
| `BACKUP_DATABASE_URL` | endereço do Neon **sem** `-pooler` |
| `BACKUP_PASSPHRASE` | uma frase longa que só você sabe (guarde no gerenciador de senhas) |

**Sem a frase, o backup não abre.** Se perdê-la, as cópias ficam inúteis.

Para testar na hora, abra **Actions > Backup do banco > Run workflow**. Cada cópia aparece no fim
da execução, em **Artifacts**.

O Neon também guarda, por conta própria, um histórico curto que permite voltar o banco algumas
horas no tempo (**Restore** no painel do projeto). Use-o para desfazer um erro recente.

### Restaurar uma cópia

1. Baixe o arquivo em **Actions > (execução do dia) > Artifacts** e descompacte o `.zip`.
2. Abra a cópia (pede a frase):

   ```powershell
   gpg --output avance.dump --decrypt avance-AAAA-MM-DD.dump.gpg
   ```

3. Crie um banco vazio (no Neon: **Branches > Create branch**, ou um projeto novo) e restaure nele:

   ```powershell
   pg_restore --no-owner --no-privileges --dbname "ENDERECO_DO_BANCO_NOVO" avance.dump
   ```

4. Confira os dados e, se estiver tudo certo, troque `DATABASE_URL` e `DATABASE_URL_UNPOOLED` na
   Netlify para o banco restaurado e publique de novo.

Faça um teste de restauração uma vez, antes de precisar de verdade.

## Publicar uma versão nova

Cada envio de código para o ramo `main` no GitHub publica sozinho. Como cada publicação gasta
15 créditos, junte várias mudanças num envio só.

## Suspender uma loja (mensalidade em atraso)

No Neon, abra **SQL Editor** e rode, trocando o nome:

```sql
update stores set status = 'suspended' where name = 'Nome da Loja';
```

A equipe da loja passa a ver a página de loja suspensa, e os dados continuam guardados. Para
reativar, rode o mesmo comando com `'active'`.
