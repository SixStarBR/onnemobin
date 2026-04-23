# Onne Mobin — Guia de Deploy Completo
## Railway + Render (Backend + Banco de Dados)

---

## PASSO 1 — Preparar o código no GitHub

1. Crie uma conta em https://github.com (gratuito)
2. Crie um repositório novo chamado `onne-mobin-backend` (privado)
3. Faça upload da pasta `backend/` para o repositório
   - Ou instale o Git e rode no terminal:
     ```bash
     cd backend
     git init
     git add .
     git commit -m "Initial commit"
     git remote add origin https://github.com/SEU_USUARIO/onne-mobin-backend.git
     git push -u origin main
     ```

---

## PASSO 2 — Deploy no Railway (recomendado — mais simples)

### 2a. Criar conta
- Acesse https://railway.app
- Clique em "Start a New Project"
- Faça login com sua conta do GitHub

### 2b. Criar banco de dados PostgreSQL
1. Clique em "+ New" → "Database" → "PostgreSQL"
2. Aguarde 30 segundos até criar
3. Clique no banco criado → aba "Connect"
4. Copie o valor de `DATABASE_URL` (você vai usar em breve)

### 2c. Deploy do backend
1. Clique em "+ New" → "GitHub Repo"
2. Selecione `onne-mobin-backend`
3. Railway detecta Node.js automaticamente ✅

### 2d. Configurar variáveis de ambiente
No painel do serviço → aba "Variables", adicione:

| Variável | Valor |
|---|---|
| `DATABASE_URL` | Cole o valor copiado no passo 2b |
| `JWT_SECRET` | Uma string longa aleatória (ex: gere em https://www.uuidgenerator.net/) |
| `NODE_ENV` | `production` |
| `GOOGLE_MAPS_API_KEY` | Sua chave do Google Maps (veja Passo 4) |
| `FRONTEND_URL` | URL do seu frontend (configure depois) |

### 2e. Executar migration e seed
No painel do serviço → aba "Deploy" → "Run Command":
```
npm run migrate
```
Depois:
```
npm run seed
```

### 2f. Pegar a URL do backend
- No painel → aba "Settings" → "Domains" → clique em "Generate Domain"
- Exemplo: `https://onne-mobin-api.up.railway.app`
- **Anote esta URL** — o app mobile vai usar ela

---

## PASSO 3 — Deploy no Render (alternativa gratuita)

### 3a. Criar conta
- Acesse https://render.com
- Faça login com GitHub

### 3b. Criar PostgreSQL
1. Dashboard → "New" → "PostgreSQL"
2. Nome: `onne-mobin-db`
3. Plan: Free
4. Copie a "External Database URL"

### 3c. Criar Web Service
1. Dashboard → "New" → "Web Service"
2. Conecte o repositório `onne-mobin-backend`
3. Configurações:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Plan:** Free (750h/mês)
4. Adicione as mesmas variáveis de ambiente do passo 2d

### ⚠️ Nota Render Free
O plano gratuito do Render "hiberna" após 15 min sem uso.
Para produção, use o plano Starter ($7/mês) ou Railway.

---

## PASSO 4 — Google Maps API Key (para cálculo de distâncias)

1. Acesse https://console.cloud.google.com
2. Crie um projeto novo
3. Ative as APIs:
   - **Distance Matrix API**
   - **Geocoding API**
   - **Maps JavaScript API** (para o mapa no painel admin)
4. Vá em "Credentials" → "Create Credentials" → "API Key"
5. Restrinja a chave ao seu domínio backend (recomendado)
6. Cole no Railway/Render como `GOOGLE_MAPS_API_KEY`

**Custo estimado:** ~R$0 para baixo volume (200 créditos grátis/mês)

---

## PASSO 5 — Firebase (notificações push no app mobile)

1. Acesse https://console.firebase.google.com
2. Crie um projeto `onne-mobin`
3. Vá em "Project Settings" → "Service Accounts"
4. Clique em "Generate new private key" → baixe o JSON
5. Extraia do JSON:
   - `project_id` → `FIREBASE_PROJECT_ID`
   - `private_key` → `FIREBASE_PRIVATE_KEY`
   - `client_email` → `FIREBASE_CLIENT_EMAIL`
6. Adicione essas variáveis no Railway/Render

---

## PASSO 6 — Testar a API

Depois do deploy, teste no navegador:

```
GET https://SUA-URL.up.railway.app/health
```
Resposta esperada:
```json
{"status":"ok","version":"1.0.0","app":"Onne Mobin API"}
```

Teste o login:
```
POST https://SUA-URL.up.railway.app/api/auth/login
Content-Type: application/json

{"login_code": "admin01", "password": "admin123"}
```

---

## PASSO 7 — Conectar o frontend ao backend

No arquivo HTML do painel admin, substitua:
```javascript
const API_URL = 'https://SUA-URL.up.railway.app';
```

---

## RESUMO DE CUSTOS MENSAIS

| Serviço | Plano | Custo |
|---|---|---|
| Railway (backend) | Hobby | ~$5/mês |
| Railway (PostgreSQL) | Hobby | ~$5/mês |
| Google Maps API | Pay-as-you-go | ~R$0–50 |
| Firebase | Spark (grátis) | R$0 |
| **Total** | | **~R$50–130/mês** |

---

## CREDENCIAIS PADRÃO (após seed)

| Tipo | Código | Senha |
|---|---|---|
| Admin | admin01 | admin123 |
| Admin | admin02 | admin123 |
| Motorista | mot001 | mot123 |
| Motorista | mot002 | mot123 |

⚠️ **Troque todas as senhas imediatamente após o primeiro login!**

---

## ESTRUTURA DE ARQUIVOS DO BACKEND

```
backend/
├── src/
│   ├── server.js          ← Servidor principal (Express + Socket.io)
│   ├── db/
│   │   ├── pool.js        ← Conexão com PostgreSQL
│   │   ├── migrate.js     ← Cria tabelas
│   │   └── seed.js        ← Dados iniciais
│   ├── middleware/
│   │   └── auth.js        ← Validação JWT
│   └── routes/
│       ├── auth.js        ← Login/logout (admin e motorista)
│       ├── demands.js     ← CRUD demandas + eventos
│       ├── gps.js         ← Rastreamento GPS em tempo real
│       ├── drivers.js     ← CRUD motoristas + veículos
│       └── clients.js     ← CRUD clientes + admins
├── .env.example           ← Template de variáveis de ambiente
├── railway.toml           ← Config Railway
├── render.yaml            ← Config Render
└── package.json
```

---

## ENDPOINTS DA API

### Autenticação
- `POST /api/auth/login` — Login único (admin ou motorista)
- `POST /api/auth/logout` — Logout
- `GET  /api/auth/me` — Dados do usuário logado

### Demandas
- `GET    /api/demands` — Listar (admin, com filtros)
- `GET    /api/demands/mine` — Demandas do motorista logado
- `POST   /api/demands` — Criar (admin)
- `GET    /api/demands/:id` — Detalhes
- `PATCH  /api/demands/:id/assign` — Atribuir motorista (admin)
- `PATCH  /api/demands/:id/accept` — Aceitar (motorista)
- `POST   /api/demands/:id/events` — Registrar evento GPS
- `GET    /api/demands/:id/events` — Histórico de eventos

### GPS / Rastreamento
- `POST /api/gps` — Enviar posição (motorista, a cada 3–5s)
- `GET  /api/gps/live` — Posição atual de todos os motoristas
- `GET  /api/gps/track/:demandId` — Rota completa de uma viagem

### Motoristas
- `GET    /api/drivers` — Listar
- `POST   /api/drivers` — Cadastrar
- `PATCH  /api/drivers/:id` — Editar
- `PATCH  /api/drivers/:id/block` — Bloquear/desbloquear
- `POST   /api/drivers/:id/vehicles` — Adicionar veículo

### Clientes
- `GET   /api/clients` — Listar
- `POST  /api/clients` — Cadastrar
- `PATCH /api/clients/:id` — Editar

### Admins
- `GET   /api/admins` — Listar
- `POST  /api/admins` — Criar
- `PATCH /api/admins/:id/password` — Trocar senha
- `PATCH /api/admins/:id/revoke` — Revogar acesso

### WebSocket Events (Socket.io)
- `driver:gps` → Motorista envia localização
- `driver:location` ← Admin recebe em tempo real
- `driver:offline` ← Admin notificado quando motorista desconecta
- `admin:notify_driver` → Admin envia mensagem para motorista
- `notification` ← Motorista recebe notificação
