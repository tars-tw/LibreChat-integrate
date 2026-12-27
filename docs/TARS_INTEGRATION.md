# TARS.ai(LibreChat × pwc_tars)啟動與更新指南

本 repo 是 LibreChat 作為 pwc_tars 產品(UI/UX 層)的整合版本。本文件只講三件事:

1. [第一次啟動](#1-第一次啟動) — 從 clone 到跑起來的完整步驟
2. [Commit 更新後如何更新](#2-commit-更新後如何更新)
3. [設定檔變更紀錄](#3-設定檔變更紀錄) — `.env` / `librechat.yaml` 每次異動記在這裡

> 各整合功能(認證、LiteLLM gateway、MCP gateway、SQL agent、長期記憶…)的架構與關鍵檔案說明在根目錄 [CLAUDE.md](../CLAUDE.md);本文件不重複。

---

## 1. 第一次啟動

### 1.1 前置需求

| 需求 | 說明 | 檢查 |
|---|---|---|
| Node.js **24.16.0** | `nvm use` 讀 `.nvmrc`;沒裝先 `nvm install 24.16.0` | `node -v` |
| Docker | 只用來跑依賴服務(MongoDB + Meilisearch),**不跑官方 api image** | `docker info` |
| **pwc_tars** (`:5000`) | 登入/知識庫/工具的真正後端,由 pwc_tars 專案自己啟動 | `curl localhost:5000/api/auth/sso/status` |
| **LiteLLM 閘道** (`:4000`) | 所有模型呼叫都經過它;獨立專案(LiteLLM fork `Chrisliao0806/litellm` 的 `deploy/tars/`),本機用 conda 跑,步驟見其 README「本機開發」。LibreChat 不需要它的任何設定,位址與金鑰由 pwc_tars sys_config `KEY_LITELLM_BASE_URL` / `KEY_LITELLM_API_KEY` 提供 | `curl localhost:4000/health/readiness` 回 `200` |
| Langflow (`:7860`) | 用 Langflow 整合才需要;須為 TARS 版 `langflow_tars` `187d365173`(`feat/langflow-sso`)之後的版本,舊版沒有 `/api/v1/tars/*`,Workflow 頁與從對話執行 flow 都會 404。建議比 LibreChat 先啟動 | `curl localhost:7860/health`;版本:`curl -s -o /dev/null -w '%{http_code}' localhost:7860/api/v1/tars/flows` 回 `403` 為新版、`404` 為舊版 |

### 1.2 初始化指令(只做一次)

```bash
nvm use
cp .env.example .env                       # 再依 §1.3 填值
# 建立 librechat.yaml(§1.5 全文照貼;被 .gitignore,新機器要自建)
# 建立 docker-compose.override.yml(§1.4 全文照貼;被 .gitignore,新機器要自建)
docker compose up -d mongodb meilisearch   # 只起依賴服務
npm ci
npm run frontend                           # build 全部 packages + client
```

### 1.3 `.env` 一定要設的值

`cp .env.example .env` 之後,以下值在範例檔是**註解掉或未填**的,務必解註解/補上(即目前實機 `.env` 的實際設定):

| 變數 | 設成 | 作用 / 不設的後果 |
|---|---|---|
| `TARS_AUTH_URL` | `http://localhost:5000` | **整個 TARS 整合的總開關**。不設就退回原生 LibreChat(email 登入、無影子使用者、所有 tars 功能不啟用) |
| `TARS_JWT_SECRET` | 與 pwc_tars `SysConst.DEFAULT_SECRET_KEY` 相同 | pwc_tars 的 MCP 管理 API(新增/修改/刪除/測試/同步 server、工具編輯、專用腦綁定)與訊息稽核報表 API(查詢、篩選選項、執行軌跡、長期記憶檔案下載)有 `@admin_required`,LibreChat 以此金鑰替當下的管理員簽 60 秒 bearer。不設則 `/mcp-settings` 的這些操作與訊息稽核報表全部失敗(503) |
| `HOST` | `127.0.0.1`(同機)或 `0.0.0.0`(跨機) | 預設 `localhost` 在 macOS 綁 IPv6-only,pwc_tars 走 IPv4 探測會 `ECONNREFUSED` |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/LibreChat` | 後端在本機跑,連 override 打開的 27017 |
| `VITE_LANGFLOW_URL` | `http://localhost:7860` | Langflow URL 單一來源(iframe + MCP url host + SSRF 白名單)。**Vite build-time,改了要重 build 前端** |
| `LANGFLOW_API_KEY` | Langflow **系統共用帳號**(`LANGFLOW_SUPERUSER`,預設 `langflow`)的 API key | `librechat.yaml` 以 `${LANGFLOW_API_KEY}` 帶入 MCP header,也用來同步「Workflow ·」Agent,以及下載 Workflow 產生的檔案。要以系統帳號登入 Langflow 後在 Settings > API Keys 產生(管理員可從 Workflow 頁的工作區切換器進入「系統共用帳號」);其他帳號的 key 會被 Langflow 拒絕(403) |
| `HTTP_REQUEST_TIMEOUT_MS` | `1800000`(30 分鐘) | Node 預設 300 秒,涵蓋整個請求含 body。大檔上傳(含音檔轉錄、OCR)在回應前同步處理,超過上限時瀏覽器會看到請求中斷 |

以下在 `.env.example` **已預設可用**,本機 dev 不用動,但要知道它們的意義:

| 變數 | 預設 | 說明 |
|---|---|---|
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GOOGLE_KEY` | 不設(`.env.example` 已改成註解) | 設了 `TARS_AUTH_URL` 就**不需要**:OpenAI、Anthropic、Google 三個端點自動開啟(`withTarsGatewayEndpoints`),模型與金鑰一律來自 pwc_tars sys_config 的 `KEY_LITELLM_BASE_URL` / `KEY_LITELLM_API_KEY` 指向的 LiteLLM 閘道;就算設了也不會被使用,也不會要求使用者自備金鑰(pwc_tars 暫時連不上時也一樣)。LiteLLM 沒列的模型直接拒絕,不會改用 env 或使用者自己存的金鑰。只有不接 pwc_tars 的部署才需要設 |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` / `CREDS_KEY` / `CREDS_IV` / `MEILI_MASTER_KEY` | 內建範例值 | ⚠️ 是公開 repo 人人可見的值,**對外/共享環境務必重新產生** |
| `TARS_LANGFLOW_SSO_SECRET` | 內建預設值(與 pwc_tars `infra/langflow/.env.example` 相同) | Workflow 頁的一次性登入票證與 Langflow 帳號移交呼叫用它簽章,**必須和 Langflow 端(本機為 pwc_tars `infra/langflow/.env`)的同名變數相同**;兩邊都照範例檔複製就一致。要換時兩邊一起換(至少 32 字元)並都重啟。沒設定時 Workflow 頁顯示「Workflow 登入尚未完成設定」(503),兩邊不一致時顯示「登入連結已失效」。從對話執行「Workflow ·」Agent 不需要它 |
| `TARS_LITELLM_SSO_SECRET` | 不設(功能關閉) | 用 LibreChat 帳號登入 TARS-LLM(LiteLLM)Admin UI 的 client secret,**必須和閘道 `.env` 的 `GENERIC_CLIENT_SECRET` 相同**(至少 32 字元)。另需 `librechat.yaml` 的 `tars.litellm.adminUrl`(或 `tars.litellm.signIn.redirectUri`)指出閘道位址,以及 pwc_tars sys_config `KEY_LITELLM_ADMIN_KEY`(pwc_tars 用它把使用者與群組同步成 LiteLLM 的使用者與 team;沒同步過的帳號登入會被 LiteLLM 以 5 人上限擋下)。閘道端設定見 litellm `deploy/tars/README.md`「用呼叫端的帳號登入 Admin UI」 |
| `SCHEDULES_SINGLE_PROCESS` | `true` | 排程聊天(側欄「排程」)的執行引擎開關,見下方說明。不設且沒有 Redis 時,排程入口仍會出現,但新增/修改排程回 503、排程也不會觸發,後端 log 有 `[schedules] scheduler NOT started` |
| `TARS_ADMIN_ROLE_IDS` | `1` | pwc_tars `role_id` 屬此集合者 → LibreChat ADMIN |
| `TARS_PLUGIN_TOOL_TIMEOUT_MS` | `240000`(4 分鐘) | 聊天室呼叫 pwc_tars 外掛工具(`tars_tool_sdk`,`POST /api/langflow-service/tools/<name>`)的上限。外掛本身由 pwc_tars `backend/.env` 的 `TARS_TOOL_PLUGINS_DIR` 載入,LibreChat 這邊不用設定;在專用腦管理的「外掛工具」區塊決定每個腦要顯示哪些 |

> **排程聊天與部署方式**:排程引擎要知道「同一個排程現在是不是有人在跑」。這份資訊預設存在 LibreChat process 的記憶體裡,只有一個 process 時是準確的;若同時跑多個 LibreChat(多台機器、PM2 cluster、多個容器副本)又沒有共用的 Redis,每個 process 只看得到自己的執行狀態,可能把別台正在跑的排程誤判為中斷、重複佔用額度。`SCHEDULES_SINGLE_PROCESS=true` 就是宣告「只有一個 process」,符合本文件的部署方式(單一 `npm run backend`)。**要擴成多個 LibreChat 時**:架 Redis、設 `USE_REDIS=true`(`USE_REDIS_STREAMS` 跟著預設開啟)與 `REDIS_URI`,並拿掉 `SCHEDULES_SINGLE_PROCESS`。另外,會「中途停下來等人」的排程 agent(工具核准 `endpoints.agents.toolApproval`,或 `ask_user_question` 詢問使用者)一定要有 Redis 才能跑,沒有時該次排程直接失敗;目前 `librechat.yaml` 兩者都沒開,所以不受影響。

> Langflow 的 project id **不用設**:MCP 連線改走 `/api/v1/tars/mcp/streamable`,涵蓋所有使用者、所有專案的 flow,不再需要 `LANGFLOW_PROJECT_ID`。Langflow 端要設的值(`TARS_LANGFLOW_SSO_SECRET`、正式部署要關閉 auto login 等)見 pwc_tars `infra/langflow/README.md`。

### 1.4 `docker-compose.override.yml`(全文)

被 `.gitignore`,新機器 clone 後沒有此檔,照貼即可。作用:把依賴服務 port 對外開放,讓本機 `npm run backend` 連得到;不啟動官方 api image。

```yaml
# 本機開發用：把依賴服務的 port 對外開放，讓本機 npm run backend 連得到。
# 只啟動 mongodb 與 meilisearch，不啟動官方 api image。
services:
  mongodb:
    ports:
      - "27017:27017"
  meilisearch:
    ports:
      - "7700:7700"
```

### 1.5 `librechat.yaml`(全文)

被 `.gitignore`,新機器要自建。全用 `${...}` 帶 `.env` 的值或 `tars://local` 探索標記,host、api key、project id 都不寫死,**照貼到專案根目錄即可,一個字都不用改**:

```yaml
# LibreChat configuration
# Docs: https://www.librechat.ai/docs/configuration/librechat_yaml
version: 1.3.13
cache: true

# The local Langflow host is auto-exempted from the MCP SSRF block — its host:port is derived
# from VITE_LANGFLOW_URL in code (api/server/services/initializeMCPs.js), so no host is hardcoded
# here. Add other services to mcpSettings.allowedAddresses if you need to exempt them too.

interface:
  marketplace:
    use: false
  langflow: false
  # Scheduled chats (upstream default: off). Firing needs Redis streams or, on a
  # single replica without Redis, SCHEDULES_SINGLE_PROCESS=true in .env.
  schedules:
    use: true
    create: true

endpoints:
  agents:
    # Capabilities available to Agents. `tools` is what lets an Agent call MCP tools
    # (e.g. the Langflow flows exposed below).
    capabilities:
      - tools
      - actions
      - file_search
      - artifacts
      - execute_code
      - web_search
      - sql_agent
      - rag_agent
      - chart_agent
      - file_agent
      - skills
      - context
    # Append "Current date: YYYY-MM-DD (Weekday)" (user's timezone) to every agent turn, as
    # pwc_tars's own chat does, so relative ranges ("the last month") reach tools as real
    # dates instead of the model's training-era guess. Skipped for agents whose instructions
    # already use {{current_date}} / {{current_datetime}} / {{iso_datetime}}. Default: true.
    injectCurrentDate: true

  custom:
    # Local (地端) models served by vLLM. This endpoint is fully auto-discovered
    # from the pwc_tars model registry — the special baseURL `tars://local` tells
    # LibreChat to source BOTH the model list and each model's host live from
    # pwc_tars `GET /api/model/health_status` (30s TTL cache):
    #   - Which models appear = whichever local models are currently loaded on any
    #     vLLM host (availability-gated; the whole endpoint is hidden when none are
    #     up or pwc_tars is unreachable — nothing to fall back to).
    #   - Each model routes to its OWN host (models may live on different machines;
    #     e.g. gemma-4-31B and a deepseek-reasoner build can be on separate boxes).
    # Add a local model purely on the pwc_tars side (register it in model_profile
    # with its endpoint + serve it on vLLM) and it appears here with ZERO LibreChat
    # config. `models.default` is nominal only (schema requires ≥1); the real list
    # always comes from pwc_tars.
    - name: 'vLLM'
      # vLLM runs without --api-key, so any non-empty placeholder works. The real
      # per-model baseURL is injected at request time (see tars://local above).
      apiKey: 'EMPTY'
      baseURL: 'tars://local'
      models:
        default: ['gemma-4-31B', 'gemma-4-26B-A4B']
      titleConvo: true
      titleModel: 'current_model'
      modelDisplayLabel: 'vLLM'

# Web search runs on Tavily alone (search + page extract, no reranker), so no other
# provider's key is ever consulted and users get no key/provider dialog. The key is
# pwc_tars's sys_config KEY_TAVILY (系統參數設定), read live with a 30s cache — rotate
# it there, not in .env. Unset or pwc_tars unreachable → web search is unavailable.
webSearch:
  searchProvider: 'tavily'
  scraperProvider: 'tavily'
  rerankerType: 'none'
  tavilyApiKey: '${tars:KEY_TAVILY}'

mcpServers:
  # Langflow integration — Langflow flows exposed as callable tools (the "Workflow ·" agents).
  # Each chatting user gets the shared account's MCP-enabled flows plus their own, in any project;
  # a flow is published by its MCP switch in Langflow. Nothing here is per-machine: the host is
  # ${VITE_LANGFLOW_URL} (.env) and the key ${LANGFLOW_API_KEY} (.env), which must be the Langflow
  # system account's (LANGFLOW_SUPERUSER) — Langflow refuses any other key on this endpoint.
  # The key `workflow` is product-facing (tool library, chat tool-call cards, the `_mcp_workflow`
  # tool-name suffix) and must match TARS_WORKFLOW_MCP_SERVER_NAME, which the agent sync reads.
  workflow:
    type: streamable-http
    url: '${VITE_LANGFLOW_URL}/api/v1/tars/mcp/streamable'
    headers:
      x-api-key: '${LANGFLOW_API_KEY}'
      # 把發話者的 LibreChat user id 以 Langflow request-variable header 帶進 flow：
      # Langflow 會把 x-langflow-global-var-* 放進 graph.context.request_variables，
      # 這個佔位符讓 workflow 的 MCP 連線變成 per-user scoped。
      x-langflow-global-var-librechat_user_id: '{{LIBRECHAT_USER_ID}}'
      # 發話者對應的 pwc_tars 使用者（sys_user.id）；pwc_tars 依此限制可用的知識庫，沒帶就不能用知識庫。
      x-langflow-global-var-tars_user_id: '{{LIBRECHAT_USER_TARSID}}'
    title: 'Workflow'
    description: '將 Workflow 流程作為可呼叫的工具'
    timeout: 60000
    # langflow_tars reports progress every second while a flow runs (on by default; off with
    # LANGFLOW_MCP_SERVER_ENABLE_PROGRESS_NOTIFICATIONS=false), and `timeout` restarts on each report,
    # so it bounds a silent flow; `maxTotalTimeout` bounds the whole run.
    maxTotalTimeout: 1800000
    # Hidden from the regular chat input toggle — the per-flow "Workflow ·" Agents are the
    # intended entry point. The server still loads on startup so those Agents can call its tools.
    chatMenu: false
    startup: true
```

### 1.6 啟動

依下列順序啟動,後面的服務依賴前面的:

| 順序 | 服務 | 指令 / 說明 |
|---|---|---|
| 1 | LiteLLM 閘道的 PostgreSQL | 閘道自己的資料庫;本機若用 Docker 跑且沒設 restart policy,重開機後要先 `docker start <容器>` |
| 2 | LiteLLM 閘道(`:4000`) | 在 fork 的 `deploy/tars/`:`conda activate tars-litellm && set -a && source .env && set +a && litellm --config config.yaml --port 4000 --num_workers 1`。不要同時開 Docker 版閘道,兩者都用 `:4000` |
| 3 | pwc_tars 後端(`:5000`) | 由 pwc_tars 專案啟動 |
| 4 | MongoDB + Meilisearch | `docker compose up -d mongodb meilisearch` |
| 5 | LibreChat | 見下方 Dev 模式或實際服務 |
| (選用) | pwc_tars 前端(`:3000`) | 要用 pwc_tars 自己的介面時才需要 |

順序反了不必重啟:LibreChat 比 pwc_tars 或閘道先起來時,模型清單暫時是空的,它們起來後約一分鐘自動恢復。

**Dev 模式(日常開發)★ — 兩個常駐終端機分頁:**

```bash
npm run backend:dev
```

```bash
npm run frontend:dev
```

→ 瀏覽器開 **http://localhost:3090**,用 pwc_tars 帳號(username)登入。

- `:3090` = Vite dev server,前端改動即時熱更新;API 請求 proxy 到 `:3080`。
- `/api/`(後端 JS)改動 nodemon 自動重啟;**改到 `packages/*` 要先跑對應 `npm run build:<套件>` 再重啟前端 dev server**(Vite 不會偵測 `packages/*/dist` 變更)。

**實際服務(production,單一服務):**

```bash
npm run frontend     # 完整建置:packages + client,VITE_* 在此固化進前端
npm run backend      # Express 在 :3080 同時 serve 打包好的前端 + API
```

→ 瀏覽器開 **http://localhost:3080**。

- `:3080` 吐的是「上次 build 的靜態前端」——改了 `client/` 沒重跑 `npm run frontend`(或 `cd client && npm run build`)就永遠是舊畫面。
- 對外部署時把網域指到 `:3080`,並改 `.env`:`VITE_LANGFLOW_URL` 設為對外 Langflow 網址(**要用主站同網域的子網域**,否則 iframe 被第三方 cookie 政策擋)、重新產生 `JWT_*`/`CREDS_*`、確認 `TARS_LANGFLOW_SSO_SECRET` 與 Langflow 端相同(沿用範例檔預設值即可;若有更換,兩邊一起換並都重啟)。改任何 `VITE_*` 都要重跑 `npm run frontend`。

---

## 2. Commit 更新後如何更新

`packages/*` 是先編譯成 `dist/` 才被 `/api` 與 `/client` 引用;拉了別人的 commit 不重建,後端就用到過時的 dist(典型症狀:`xxx is not a function`)。所以**每次 `git pull` / 切分支後,先重建再啟動**:

**(a) `package-lock.json` 沒變(預設走這條):**

```bash
npm run build        # turbo 全部 packages 重建,有快取沒變的自動 skip
```

**(b) `package-lock.json` 變了(先補依賴):**

```bash
npm ci
npm run build
```

> 拿不準 lockfile 有沒有變就直接走 (a);真的缺套件 build 會明確報錯(`Cannot find module`),那時再 `npm ci`。

重建後重啟:

- Dev:重啟 `npm run backend:dev` 與 `npm run frontend:dev`(必要時先刪 `client/node_modules/.vite`)。
- Production:重跑 `npm run frontend` + `npm run backend`。
- 瀏覽器硬重新整理 **Cmd+Shift+R** 清舊 bundle。

同時檢查 [§3 變更紀錄](#3-設定檔變更紀錄):若這次更新有新的 `.env` / `librechat.yaml` 要求,照紀錄補上再啟動。

> ⚠️ **`npm run smart-reinstall` 是破壞性的**:需要重裝時它會「先刪光 `node_modules` → `npm cache clean --force` → `npm ci`」,中途失敗(常見:`~/.npm` 有 root-owned 檔案報 `EACCES`)會落到完全沒依賴的狀態。日常更新優先用上面 (a)/(b);要用它先修權限:`sudo chown -R $(id -u):$(id -g) ~/.npm`。

---

## 3. 設定檔變更紀錄

`.env` 與 `librechat.yaml` 都被 `.gitignore`,git 看不到它們的歷史——**每次異動必須在此表新增一列**(新的放最上面),更新環境的人照表補設定。

| 日期 | 檔案 | 變更內容 | 相關 commit |
|---|---|---|---|
| 2026-12-31 | 資料庫（`.env`、`librechat.yaml` 的設定值無異動） | 使用者不能再自行新增 OpenAI、Anthropic、Google 的 API key，對話與模型清單只使用管理員設定的 key：優先採用「模型金鑰管理」，未設定時才使用 `.env` 中的真實 key。先前儲存的個人 key 不再使用；`PUT /api/keys` 對這三家供應商回 403，`POST /api/user/plugins` 對 OpenAI、Gemini 圖片工具的個人 key 也回 403。下載舊 Assistants 檔案用的個人 OpenAI key（`ASSISTANTS_API_KEY=user_provided`）同樣不能再儲存，先前儲存的仍可用來下載舊檔案。**更新前請先確認**開放使用的供應商都已設定 key，否則原本使用個人 key 的使用者會無法對話。建議一併清除舊的個人 key（刪除後無法復原）：在 MongoDB 執行 `db.getCollection('keys').deleteMany({ name: { $in: ['openAI', 'anthropic', 'google'] } })`。自訂端點、Azure、Bedrock 不受影響。 | `fix/remove-user-provider-keys` |
| 2026-12-29 | pwc_tars 資料庫、`librechat.yaml`（選用） | 新增工具推薦與個人 SOP（Tool Memory），預設關閉，由管理員在「系統參數設定 → 工具推薦設定」開啟。部署順序：先執行 pwc_tars 的 `backend/sql/3_update_sql/before_20261229/create_tool_memory_tables.sql` 並更新 pwc_tars，再更新 LibreChat。`.env` 須設定 `TARS_JWT_SECRET`。`librechat.yaml` 可用 `tars.toolMemory` 設定預設值（欄位見 `librechat.example.yaml`），pwc_tars `sys_config` 的 `TOOL_MEMORY_*` 有值時以 `sys_config` 為準。上述 SQL 會寫入這些值，因此一般不需要修改 `librechat.yaml`。 | `feat/tool-memory-recommendation` |
| 2026-12-24 | `librechat.yaml`（選用） | 新增 `fileConfig.extensions`（以副檔名為鍵，`parse` 決定是否先嘗試讀取，`description` 為備註，`instructions` 為給模型的用法提示，使用者開啟「執行程式碼」時會提供給模型；備註與用法提示都會傳送到使用者的瀏覽器，請勿填寫機密資訊）與 `fileConfig.extensionPreviewTokens`（預設 `2000` 個 Token，開啟「執行程式碼」時模型直接看到的檔案開頭長度），用來支援內建格式以外的檔案，例如 `s2p`、`s4p`。兩者都可以不設：管理員可在「系統管理 → 系統參數設定 → 檔案格式」（`/system-config?tab=file-formats`）即時新增、修改與刪除，不需重新啟動，修改會疊在 `librechat.yaml` 之上。使用者附上的這類檔案需要用程式讀取或分析時，系統會自動開啟「執行程式碼」並說明原因；系統未開放、角色沒有 `RUN_CODE` 權限，或 Agent 沒有這項工具時，改為顯示警告。`.env` 無新增值。若要用 Python 套件解析新格式，程式碼執行環境（`code-interpreter-integrate`）要預先安裝對應的套件，例如 `s2p`、`s4p` 需要 `scikit-rf`（code interpreter `2.0.3` 起已預裝）。 | `feat/file-extensions` |
| 2026-12-23 | `librechat.yaml`（選用） | 附件過長而遭截斷時，模型可用新工具「讀取附件內容」（`read_attachment_text`）分段讀取其餘內容，或以關鍵字搜尋；搜尋時繁體與簡體中文可互相比對。在 `fileConfig.longFiles` 下設定 `pagedRead: true` 即可啟用（預設關閉，須同時設定 `enabled: true`）；單次回傳的字元數上限由 `pageChars` 設定（預設 `20000`，可設 `1000`～`200000`），且不超過模型 context window 的四分之一；單次關鍵字搜尋的時間上限由 `searchTimeoutMs` 設定（預設 `5000` 毫秒，可設 `100`～`30000`），超過時先回傳已找到的結果與續搜位置。須設定 `TARS_AUTH_URL`，使用的模型也須支援工具呼叫：對話中只要附有圖片與試算表以外的檔案，就會帶入這個工具。修改後須重啟後端。**未設定 `pagedRead` 的部署維持原行為**（模型只能讀到檔案開頭保留下來的部分）。`.env` 無異動。 | `feat/paged-file-read-v2` |
| 2026-12-17 | pwc_tars 資料庫 / `docker-compose.yml`、`librechat.yaml`（選用） | 新增企業檔案解密 API 整合（全系統單一設定，管理頁位於 TARS 2.0「系統管理 → 檔案解密設定」`/admin/file-decryption`）：TLS 憑證預設以系統 CA 驗證，解密端點使用企業內部 CA 核發的憑證時，由管理員在管理頁上傳或貼上該 CA 憑證（pwc_tars 不讀取部署主機的憑證目錄，以免網站私鑰進入後端容器），支援全系統共用或個人自訂 Token、與 MCP 相同的使用者 ID 設定方式（固定值、`{{TARS_CURRENT_LOGINID}}` 系統變數或使用者自訂）、可設定的請求格式（`raw_binary`、`multipart_form`、`json_base64`）與回應格式（`raw_binary`、`json_base64`），以及健康狀態檢查與檔案解密測試。LibreChat-integrate 涵蓋對話附件（含 Agent 檔案上傳）、圖片、個人／Agent／Assistant 大頭貼、對話匯入、技能匯入與上傳，語音轉文字（STT）音訊檔，以及 MCP 工具回傳或以下載連結提供的檔案（`pwc_tars` 與 `langflow_tars` 分別處理各自的上傳與讀取路徑）；未涵蓋 MCP 工具直接回傳的內嵌圖片、`/api/agents/v1` 與 Responses API 請求中的 `input_file`，以及啟用前已儲存的檔案；「必須由個人設定」模式下，無法對應 TARS 使用者的上傳（例如未連結 TARS 的帳號）一律拒絕，僅背景作業與讀取系統內既有檔案時改用系統 Token；限制：瀏覽器無法解碼加密圖片，因此對話中的加密圖片在上傳完成前沒有預覽，需先裁切的大頭貼則無法使用加密圖片；預設依檔案簽章（Magic Bytes，`IGEF`）偵測加密檔案，解密失敗時採用 `fail_closed`。LibreChat 與 Langflow 從未取得 pwc_tars 的解密規則時（例如 pwc_tars 尚未啟動），帶有 `IGEF` 簽章的檔案會被拒絕，未加密的檔案不受影響；若已取得規則後 pwc_tars 中斷，則沿用最後一次取得的規則。pwc_tars 須先執行 `backend/sql/3_update_sql/before_20261217/create_file_decryption_tables.sql`；Token 一律加密儲存，正式環境建議在 pwc_tars 設定獨立的加密金鑰 `TARS_SECRET_ENCRYPTION_KEY`（未設定時使用由系統金鑰衍生的金鑰；更換金鑰後須重新填寫已儲存的 Token）；pwc_tars 另可視需要設定環境變數 `TARS_DECRYPT_DEFAULT_TOKEN` 或 `TARS_DECRYPT_DEFAULT_TOKEN_FILE`（未於管理頁填寫時使用的系統 Token）、`FILE_DECRYPTION_ALLOWED_HOSTS`（允許的解密 API 主機清單，以逗號分隔）；`FILE_DECRYPTION_ALLOW_HTTP` 與 `FILE_DECRYPTION_ALLOW_LOOPBACK` 僅供測試環境使用；`librechat.yaml` 可視需要設定 `tars.fileDecryption`（`enabled` 預設 `true`、`policyCacheTtlMs` 預設 `30000`、`timeoutMs` 預設 `120000`）。 | `feat/file-decryption-api` |
| 2026-12-16 | `librechat.yaml`(可選) | 訊息稽核「執行明細」新增「重現這則訊息」（實驗版），預設顯示，不需要額外設定。要隱藏時在 `tars:` 下加入 `messageReplay:` → `enabled: false` 並重啟後端，按鈕會隱藏，重現用的 API 也會回 404。重現時複製給稽核人員的附件，保留天數由 `tars.replayFiles.retentionDays` 設定（預設 7 天），單次複製的總容量上限由 `maxTotalBytes` 設定（預設 `104857600`，即 100MB）。 | — |
| 2026-12-14 | `librechat.yaml`、langflow_tars | Workflow 執行超過 60 秒不再遭中斷：Langflow 在流程執行中每秒回報進度，LibreChat 每收到一次就重新計時，`timeout: 60000` 變成「Langflow 連續 60 秒沒有回報進度」才算逾時。`mcpServers.workflow` 新增 `maxTotalTimeout: 1800000`（整個流程最多 30 分鐘；未設定則不限），`librechat.yaml` 中的任何 MCP 伺服器都可設定（使用者自建的伺服器不可）；其他會回報進度的 MCP 伺服器同樣會重新計時，需要整體上限時請一併設定。langflow_tars 須包含 `fix/mcp-progress-notifications`：進度通知在 fork 改為預設開啟（upstream 預設關閉），`.env` 無須設定；要關閉時設 `LANGFLOW_MCP_SERVER_ENABLE_PROGRESS_NOTIFICATIONS=false`，Workflow 就回到 60 秒上限。較舊的 langflow_tars 不會送出進度，同樣是 60 秒上限。 | `fix/mcp-progress-timeout`、langflow_tars `fix/mcp-progress-notifications` |
| 2026-12-03 | `.env`、pwc_tars sys_config、LiteLLM 部署 | 模型與供應商金鑰改由 LiteLLM 管理介面(Models、Credentials)管理,pwc_tars 與 TARS.ai 的模型呼叫**一律**經 LiteLLM,直連供應商的路徑全部移除(只有部署在 vLLM 上的 LoRA 例外)。閘道是獨立部署的專案(LiteLLM fork `Chrisliao0806/litellm` 的 `deploy/tars/`,建置、部署、升級見其 README),pwc_tars 與 TARS.ai 只是呼叫端;pwc_tars 端的設定、一次性搬遷與鏡像規則見 pwc_tars `backend/apps/services/litellm_gateway/README.md`。<br>**升級順序**:① pwc_tars 執行 `backend/sql/3_update_sql/before_20261202/add_litellm_gateway_sys_config.sql`(新增 `KEY_LITELLM_BASE_URL`、`KEY_LITELLM_API_KEY`,刪除 `FLAG_USE_LIBRECHAT_LLM`、`FLAG_USE_LITELLM`);② 部署閘道(`tars-litellm` 映像)並填好這兩列;③ 以 `backend/scripts/seed_litellm_models.py --apply` 把現有模型與 sys_config 供應商金鑰搬進 LiteLLM(「not moved」的模型要先處理,升級後 LiteLLM 沒有的模型會被移除);④ 更新 pwc_tars 與 TARS.ai。pwc_tars 與 TARS.ai 須一起更新。<br>**行為改變**:模型管理只能指派使用權限,新增、修改、刪除模型改到 LiteLLM;模型金鑰管理只保留費用查詢金鑰;sys_config 的 `KEY_OPEN_AI_API`、`KEY_GEMINI_API`、`KEY_VERTEX_AI_API`、`KEY_ANTHROPIC_API`、`KEY_DEEPSEEK_API`、`KEY_AZURE_OPENAI_API` 不再被讀取(可清空);TARS.ai 不再讀 Vertex service account(`GOOGLE_SERVICE_KEY_FILE` 只對未經 LiteLLM 的 upstream Vertex 端點有意義);LiteLLM 沒列的模型呼叫會直接失敗,不會改用 env 或使用者在「我的金鑰」存過的個人金鑰;LiteLLM 或 pwc_tars 無法連線時兩邊都無法呼叫模型,TARS.ai 的模型清單暫時為空(恢復後約一分鐘自動回來,不必重啟)。`VLLM_API_KEY` 仍用於 vLLM 健康檢查、`/tokenize` 與 LoRA。<br>**設定**:`.env` 的 `LLM_GATEWAY_ALLOW_UNAUTHENTICATED`、`LLM_GATEWAY_SERVICE_KEY`、`LLM_GATEWAY_BODY_LIMIT` 可刪除(`/api/agents/v1m` 已移除);`.env` 的 `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GOOGLE_KEY` 不再需要(可刪);`librechat.yaml` 的 `speech.stt` 金鑰改為 `${tars:KEY_LITELLM_API_KEY}`,可選 `tars.litellm.adminUrl`(模型管理頁「開啟 LiteLLM」的網址);`librechat.yaml` 的 `deepseek` custom endpoint(直連 `api.deepseek.com` 與 `KEY_DEEPSEEK_API`)已移除,DeepSeek 等供應商的 endpoint 由 LiteLLM 的模型清單自動建立,名稱為 `DeepSeek`(區分大小寫,以舊名 `deepseek` 儲存的對話或 Agent 需重新選擇模型)。 | `feature/litellm-gateway`、pwc_tars `feature/litellm-gateway`、LiteLLM fork `feature/tars-gateway`(皆待 commit) |
| 2026-12-03 | `librechat.yaml`(可選) | 個人記憶的新增、編輯、刪除與清空改為最多等待 pwc_tars 60 秒(原本與其他 pwc_tars 呼叫同為 15 秒),可用 `tars.memoryAssist.writeTimeoutMs` 調整(5000～300000 ms)。pwc_tars 每次寫入都會重算整份 profile 的向量,profile 較長時可能超過 15 秒,而 pwc_tars 在 LibreChat 放棄等待後仍會完成寫入,造成「顯示失敗但實際已儲存」。仍逾時時面板改為提示變更可能仍會完成。 | `fix/memory-profile-limit` |
| 2026-11-24 | pwc_tars 資料庫、`librechat.yaml`(可選) | TARS.ai 產生的 token 用量完整記入 pwc_tars `token_usage_log`:對話標題、activity / reasoning label、背景執行的 subagent 與工具、手動壓縮、臨時對話、等待人工確認(HITL)的回合,以及遠端 Agent API(`/api/agents/v1/chat/completions`、Responses API)的呼叫與其使用的 pwc_tars 工具,都經 pwc_tars `POST /api/message/record_usage` 回報;模型未回報用量時,改報 TARS.ai 自己計費用的估算值;Token 報表匯出新增「來源」「用途」「模型」「Agent」欄;這些用量的來源記為 `tars.ai`(先前測試時寫入的 `librechat` 不更動)。pwc_tars 須包含分支 `fix/llm_token_usage_meter`,並**先**執行 `backend/sql/3_update_sql/before_20261123/token_usage_log_source_request_id.sql` 再更新 pwc_tars 程式。TARS.ai 須與 pwc_tars 同時或先行更新:只更新 pwc_tars 時,舊版 TARS.ai 不帶 `X-TARS-Usage-Owner: caller`,pwc_tars 工具的 token 會在工具呼叫與鏡像訊息各記一次。`.env` 須設定 `TARS_JWT_SECRET`(未設定時回報在送出前就失敗,暫存等待重送)。pwc_tars 無法連線、逾時或回 5xx / 429 時,對話鏡像與用量回報暫存於 MongoDB `tars_outbox`,由 leader 定期重送,冪等 key 確保不重複計算;可選的 `tars.outbox.enabled`(預設 `true`,`false` 時失敗只記 log)、`intervalMs`(預設 `60000`)、`batchSize`(預設 `50`)、`maxAgeMs`(預設 7 天,逾期記錯誤 log 後放棄)。搭配未更新的 pwc_tars 時照常運作,只是這些用量不會記入(後端記 warning)。 | `fix/llm_token_usage_meter`、pwc_tars `fix/llm_token_usage_meter` |
| 2026-11-24 | `librechat.yaml`(視部署而定) | OpenAPI(Swagger)與自訂 API 類型的 MCP 伺服器也可選 OIDC 驗證(MCP 工具設定 → 伺服器管理 → 驗證方式選 OIDC)。使用者在對話中第一次使用時登入,Token 由 LibreChat 保管,每次呼叫工具時才交給 pwc_tars 轉送至該 API,pwc_tars 不會儲存,也不會寫入任何紀錄。pwc_tars 須包含分支 `feat/oidc_openapi_mcp`,否則這類工具會因缺少 Token 而失敗。`.env` 無新增值;所有 instance 的 `CREDS_KEY` 仍須相同。這類伺服器必須填寫 API 的 `base_url`(Token 會送到這裡;未填寫時 pwc_tars 會改用 OpenAPI 規格中的主機,系統無法檢查,因此會拒絕儲存)。`base_url` 若使用 http,需將 `host:port` 加入 `mcpSettings.allowedAddresses`(已設定 `mcpSettings.allowedDomains` 時改列入 `allowedDomains`),否則會拒絕儲存。IdP 核發的 Access Token 必須以該 API 為 `aud`。Redirect URI 與外部 MCP 相同:`{DOMAIN_SERVER}/api/mcp/tars_<代碼>/oauth/callback`。 | `feat/support_oidc_swagger_mcp`、pwc_tars `feat/oidc_openapi_mcp` |
| 2026-11-20 | `librechat.yaml` | `fileConfig.endpoints` 新增 `vLLM: { supportsFileParts: false }`:vLLM 不接受 OpenAI 的 `file` 內容區塊,附加 PDF 的 vLLM 對話原本會直接失敗。設定後,在 vLLM 上傳的 PDF 會在上傳時擷取文字;在其他模型上傳、之後改用 vLLM 的文件,每輪會從已儲存的檔案擷取文字後送出,擷取不到文字的文件則不送出。未設定 OCR 時,在 vLLM 上傳掃描或純圖片的 PDF 會失敗,並提示需要 OCR。**未加這行的部署維持原行為**(vLLM 附加 PDF 仍會失敗)。其他同樣不接受 `file` 區塊的 OpenAI 相容端點可比照設定;Anthropic、Google、Bedrock 端點不受影響。`.env` 無異動。 | `fix/vllm_file_part_fallback` |
| 2026-12-26 | `.env`、`librechat.yaml`(選用)、閘道 `.env` | 可用 LibreChat 帳號登入 TARS-LLM(LiteLLM)Admin UI:LibreChat 當 LiteLLM 的 OIDC 登入來源(`/litellm/sign-in` 頁、`POST /api/tars/litellm/token`、`GET /api/tars/litellm/userinfo`),pwc_tars 每 5 分鐘把使用者與使用者群組同步成 LiteLLM 的使用者與 team(管理員 → `proxy_admin`,其他人 → `internal_user_viewer`;需要 sys_config `KEY_LITELLM_ADMIN_KEY`)。`.env` 新增 `TARS_LITELLM_SSO_SECRET`(不設即關閉);`librechat.yaml` 可選 `tars.litellm.signIn.clientId`(預設 `tars-llm`)、`redirectUri`(預設取 `adminUrl` 的 origin 加 `/sso/callback`);閘道 `.env` 設 `PROXY_BASE_URL` 與 `GENERIC_*`。聊天呼叫的模型權限與額度仍以 customer 為準,不受 team 影響。 | `feature/litellm-gateway`(待 commit)、pwc_tars `feature/litellm-gateway`、litellm `feature/tars-gateway` |
| 2026-11-16 | pwc_tars sys_config / model_profile、`librechat.yaml`(有 Azure 的部署) | Azure OpenAI 與 OpenAI 可同時使用:pwc_tars 新增 sys_config `KEY_AZURE_OPENAI_API`(執行 pwc_tars `sql/3_update_sql/before_20261116/add_azure_openai_api_key_sys_config.sql`)與 model_profile 類型 `AZURE_OPENAI`。類型為 `AZURE_OPENAI`、或 endpoint 是 Azure OpenAI 資源(`*.openai.azure.com`、`*.cognitiveservices.azure.com`、`*.services.ai.azure.com`)的模型改用這把金鑰;它維持 `DEFAULT` 時沿用 `KEY_OPEN_AI_API`(pwc_tars 記一次警告),既有部署不改也能動。<br>**要同時接 OpenAI 時**:在模型金鑰管理 → Azure OpenAI 填入 Azure 金鑰,`librechat.yaml` 的 `Azure` 端點改為 `apiKey: '${tars:KEY_AZURE_OPENAI_API}'`(範本見 `librechat.yaml` 註解),再把 OpenAI 金鑰填入 `KEY_OPEN_AI_API`。順序不能反:Azure 金鑰搬走前就換掉 `KEY_OPEN_AI_API`,Azure 模型會拿到 OpenAI 的金鑰。<br>**未處理**:pwc_tars 的語音轉錄與 embedding 仍只走 `api.openai.com`。 | `feature/azure-openai-key`、pwc_tars `feature/azure-openai-key`(待 commit) |
| 2026-11-16 | 資料庫(`.env`、`librechat.yaml` 無異動) | 模型管理可為模型設定「顯示名稱」:只有通用腦聊天頁面的模型選單改以顯示名稱呈現(也可用來搜尋),知識庫選擇模型等其他畫面仍顯示名稱,模型管理清單則列在名稱下方;模型呼叫、權限、用量與稽核仍使用名稱。pwc_tars 須包含分支 `feat/model_display_name`,並**先**執行 `backend/sql/3_update_sql/before_20261116/model_profile_add_display_name.sql` 再更新 pwc_tars 程式(缺欄位時 pwc_tars 讀取 `model_profile` 會失敗)。LibreChat 搭配未更新的 pwc_tars 時照常運作,只是無法儲存顯示名稱。 | `feat/model-display-name`(待 commit) |
| 2026-11-09 | `librechat.yaml`(視部署而定) | 新增個人記憶(Memory Assist):側邊欄「個人記憶」可新增、檢視、編輯、刪除記憶,使用者可在該面板與設定 → 對話 → 記憶選擇「記憶模式」(自動更新／僅手動更新／關閉)。pwc_tars 須包含分支 `feat/refactor_memory_assist_to_api`,且 `.env` 須設定 `TARS_JWT_SECRET`。記憶抽取由 pwc_tars 以自身的模型金鑰執行,不經 LLM 閘道。可選的 `tars.memoryAssist.enabled`(預設 `true`)、`tars.memoryAssist.contextTimeoutMs`(預設 `6000`)與 `tars.memoryAssist.panelRefreshMs`(預設 `30000`,`0` 為關閉);`enabled` 設為 `false` 時,面板與 `/api/tars/memory` 一併關閉。記憶內容套用 `filters.memories` 的過濾規則,遭過濾的記憶不帶入該次對話。不要同時啟用 LibreChat 原生的 `memory:` 設定。 | `feat/personal_memory`(待 commit) |
| 2026-11-05 | 資料庫(`.env`、`librechat.yaml` 無異動) | pwc_tars `display_name` 為空時,登入與 Token 配額、報表頁面改以 `username` 作為顯示名稱。先前已存成空名稱的帳號,更新後執行一次 `node config/migrate-tars-display-names.js`(可先加 `--dry-run` 查看筆數;可重複執行,服務運行中也可執行)。未執行時,這些帳號要到下次登入才會修正。 | `fix/update_display_name_logics`(待 commit) |
| 2026-11-02 | `librechat.yaml`(視部署而定) | 支援 OIDC 驗證的 MCP 伺服器(於 MCP 工具設定 → 伺服器管理,外部 MCP + Streamable HTTP,驗證方式選 OIDC)。pwc_tars 須包含分支 `feat/support_oidc_auth_mcp_server`(`user-settings` 回傳 `tool_config`,否則使用者在「我的工具」的 OIDC 工具開關不生效)。`.env` 無新增值,但所有 instance 的 `CREDS_KEY` 必須相同(Client Secret 以此加密)。可選的 `tars.directToolCatalogTimeoutMs`(預設 `10000`)控制每台伺服器讀取工具清單的等待上限。刪除伺服器,或變更其 URL、Issuer、Client ID、代碼,會撤銷並清除所有使用者的 Token,使用者須重新登入。OIDC 提供者或 MCP 伺服器位於內網、或使用 http 時,需把 `host:port` 加入 `mcpSettings.allowedAddresses`;若已設定 `mcpSettings.allowedDomains`,`allowedAddresses` 不適用,改為把該主機列入 `allowedDomains`。Redirect URI 為 `{DOMAIN_SERVER}/api/mcp/tars_<代碼>/oauth/callback`,需在提供者端註冊。 | `feat/support_oidc_auth`(待 commit) |
| 2026-10-29 | pwc_tars sys_config / model_profile(`.env`、`librechat.yaml` 無必填變更) | 支援 Vertex AI(Gemini 企業版):pwc_tars `model_profile` 名稱帶 `(enterprise)` 的 Gemini 會自動列入 Google 端點並改走 Vertex AI。<br>**憑證**:sys_config `KEY_VERTEX_AI_API` 填 Service Account JSON 全文;API key 或欄位不全時記警告並隱藏這些模型。金鑰檔(`GOOGLE_SERVICE_KEY_FILE`、`api/data/auth.json`)只是備援,選單不會列出,模型須釘在 `GOOGLE_MODELS`;Docker 映像不含 `api/data`,請掛載金鑰檔並以 `GOOGLE_SERVICE_KEY_FILE` 指向。<br>**區域**:`GOOGLE_LOC` → `model_profile.endpoint`(路徑的 `/locations/`,其次主機名稱的 `<區域>-aiplatform`)→ `global`;格式錯誤或讀不到時拒絕請求。指定區域的釘選模型請設 `GOOGLE_LOC`。<br>**其他**:`GOOGLE_KEY=user_provided` 時,Service Account 也會解除金鑰提示,綁定一般 Gemini 的已存 agent 若無個人金鑰會回 `NO_USER_KEY`。可用模型變動時後端以 info 記錄。完整規則見 `CLAUDE.md`。 | `feat/support_gemini_enterprise_models` |
| 2026-10-28 | `librechat.yaml` | `endpoints.agents` 新增 `injectCurrentDate: true`:每個 agent turn 在 system prompt 尾段(`additional_instructions`)加一行 `Current date: YYYY-MM-DD (Weekday)`(依使用者瀏覽器時區,未送時區用伺服器時區),比照 pwc_tars 自己聊天的 `prompt_builder`。起因是客戶回報 MCP 工具在 pwc_tars 可用、LibreChat 失敗:agent 沒寫指令時模型不知道今天日期,「近一個月」被填成訓練資料年代的日期範圍(例:2025-04-22～05-22),上游 API 回 502。指令已含 `{{current_date}}` / `{{current_datetime}}` / `{{iso_datetime}}` 的 agent 不重複加;LLM gateway(`/api/agents/v1m`,pwc_tars 借模型)一律不加,pwc_tars 的 prompt 已帶日期。程式預設即為 `true`,不寫也會開;要關閉設 `false`。日期只進 prompt,工具參數仍由模型推算。`.env` 無異動。 | `feature/agent-current-date`(待 commit) |
| 2026-10-27 | `librechat.yaml` | 新增可選的 `tars.generatedLinksLimit`(預設 `20`,`0` 為關閉):對話中 TARS 工具產生過的圖表與檔案,每輪最多重新列給模型最新的幾筆,對話被摘要壓縮後模型仍拿得到連結。不設即為預設值,既有部署不用改;`.env` 無異動。 | `feat/tars_generated_file_links_no_summarization`(待 commit) |
| 2026-10-17 | `librechat.yaml` | `mcpServers.langflow` 改名為 `mcpServers.workflow`,`title` 改 `Workflow`、`description` 改中文;key 會顯示在代理建構器工具庫與對話的工具呼叫卡片,也是工具名後綴(`<flow>_mcp_workflow`),必須是 `workflow`(程式依 `TARS_WORKFLOW_MCP_SERVER_NAME` 同步 Workflow agent)。既有 agent 上的 `*_mcp_langflow` 工具在後端啟動時自動改名,不用手動遷移。Workflow 頁網址改為 `/workflow`,舊的 `/langflow` 會轉址。`.env` 無異動。 | `feature/workflow-branding`(待 commit) |
| 2026-10-15 | `librechat.yaml`、`.env` | 開啟排程聊天(upstream 預設關閉):`librechat.yaml` 的 `interface` 新增 `schedules: { use: true, create: true }`,側欄出現「排程」入口(角色權限 `SCHEDULES` 預設即開)。`.env.example` 的 `SCHEDULES_SINGLE_PROCESS=true` 改為預設開啟;既有 `.env` 沒有這行要補上,否則排程不會觸發。多個 LibreChat process 的部署改用 Redis,見 §1.3 排程說明。 | `feat/enable-scheduled-chats`(待 commit) |
| 2026-10-14 | `.env` | `.env.example` 直接帶 `TARS_LANGFLOW_SSO_SECRET` 預設值,與 pwc_tars `infra/langflow/.env.example` 相同,兩邊照範例檔複製即可;既有 `.env` 若是自己產生的值,改成範例檔的值,或維持兩邊相同即可。 | `feat/hard-code-langflow-sso-secret`(待 commit)、pwc_tars `feature/hard-code-langflow-sso-secret` |
| 2026-10-13 | `librechat.yaml`、`.env` | Langflow 改為每個 pwc_tars 使用者各自的帳號(Workflow SSO)。`librechat.yaml` 的 `mcpServers.langflow` 改為 `type: streamable-http`、`url: '${VITE_LANGFLOW_URL}/api/v1/tars/mcp/streamable'`(舊的 `/api/v1/mcp/project/${LANGFLOW_PROJECT_ID}/sse` 不再使用)。`.env` 新增必填 `TARS_LANGFLOW_SSO_SECRET`(與 Langflow 端相同);`LANGFLOW_API_KEY` 必須改用 Langflow 系統共用帳號的 key;`LANGFLOW_PROJECT_ID` 不再需要。Langflow 須同步升級到 `langflow_tars` `187d365173` 之後,否則 Workflow 頁與從對話執行 flow 都會 404;升級後也要重 build 前端。 | `a6de9bf87`、`876ec6d6a`(PR #91) |
| 2026-10-05 | `librechat.yaml` | `endpoints.agents.capabilities` 新增 `file_agent`(產生檔案的 capability 閘門)。產生檔案(`tars_generate_file`,PDF / Word / Excel / PPT)改為獨立開關,不再隨知識庫檢索、資料庫查詢、產生圖表或附加試算表自動掛上;**既有部署若未加 `file_agent`,產生檔案會整個不可用**。另有 `interface.fileAgent`(角色權限 `FILE_AGENT.USE`,預設開)。`.env` 無新增值。 | `feature/tool_plugin`(待 commit) |
| 2026-10-03 | `librechat.yaml`、`.env` | 聊天上傳改回 LibreChat 原生檔案(不再用 pwc_tars 長期記憶區)。`librechat.yaml` 新增 `fileConfig.defaultLLMDeliveryPath.overrides`,把 `text/csv`、`application/csv`、`application/vnd.ms-excel`、`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` 設為 `none`(只存原檔,整張表不會被抽成文字塞進 prompt;試算表由 pwc_tars 資料工具查詢)。`.env` 的 `TARS_MEMORY_UPLOAD_TIMEOUT_MS` 已無作用,可刪。pwc_tars 端:sys_config `KEY_LIBRECHAT_BASE_URL` 必須是 pwc_tars 連得到的 LibreChat 位址(資料工具從它的 `/api/tars/files` 下載試算表);可選 env `LIBRECHAT_DATA_CACHE_DIR`、`LIBRECHAT_DATA_FILE_MAX_BYTES`(預設 100MB)、`LIBRECHAT_DATA_CACHE_TTL_HOURS`(預設 24)、`LIBRECHAT_DATA_FILE_TIMEOUT_SEC`(預設 120)。同日再加 `speech.stt.openai`(`apiKey: '${tars:KEY_OPEN_AI_API}'` 即時讀 pwc_tars sys_config、`model: gpt-4o-mini-transcribe`)與 `fileConfig.defaultLLMDeliveryPath.overrides` 的 `audio/*: text`,音檔一律轉成逐字稿再給模型;`KEY_OPEN_AI_API` 沒有有效值時音檔上傳會失敗。`speech.stt.traditionalChinese: true` 把逐字稿轉成繁體台灣用語(OpenCC s2twp,與 pwc_tars 相同;新增依賴 `opencc-js`),附件與輸入框麥克風都套用;不設則維持模型原樣輸出。STT 改為可設多個 provider:`speech.stt.provider: openai` 為預設(麥克風與非 Gemini 對話),`speech.stt.endpoints: { google: gemini }` 讓 Gemini 對話裡附的音檔改由 `speech.stt.gemini`(`apiKey: '${tars:KEY_GEMINI_API}'`、`model: gemini-3.6-flash`,`generateContent` 直接聽音檔轉錄)處理。 | `feature/longterm_memory_fix`、pwc_tars `feature/librechat_data_file_refs`(待 commit) |
| 2026-10-02 | `librechat.yaml` | 新增 `webSearch` 區塊:網路搜尋只用 Tavily(`searchProvider`/`scraperProvider: tavily`、`rerankerType: none`),key 為 `tavilyApiKey: '${tars:KEY_TAVILY}'`,即時讀 pwc_tars sys_config `KEY_TAVILY`(30 秒快取)。`.env` 的 `TAVILY_API_KEY` 不再被網路搜尋使用;`KEY_TAVILY` 未設或 pwc_tars 連不到時網路搜尋不可用。 | `feature/web_search_tavily_only`(待 commit) |
| 2026-09-15 | `librechat.yaml` | 新增 `interface.langflow: false`,控制側欄的 Langflow(Workflow)入口,設 `true` 才顯示;程式預設即為 `false`,不設也是隱藏。`/langflow` 頁面、管理選單與 MCP 設定頁的入口不受影響。Agent 市場改回只靠既有的 `interface.marketplace.use: false` 關閉(需明確寫在 yaml,才會覆蓋 MongoDB 角色權限)。`.env` 無新增值。 | `fix/sidebar-menu-yaml-gate`(待 commit) |
| 2026-09-10 | `librechat.yaml` | 新增 `interface.marketplace.use: false`,關閉聊天左側的 Agent 市場入口。`.env` 無新增值。 | `feature/tars-ui-improvements`(待 commit) |
| 2026-09-04 | `.env` | 新增 `HTTP_REQUEST_TIMEOUT_MS=1800000`(必設,解掉長期記憶區音檔上傳的 5 分鐘天花板);可選的 `TARS_MEMORY_UPLOAD_TIMEOUT_MS` 覆寫外送端逾時,程式內建同樣是 30 分鐘,不設也可用。 | `feature/tars-memory-upload-timing`(待 commit) |
| 2026-08-29 | `librechat.yaml` | `endpoints.agents.capabilities` 新增 `sql_agent`、`chart_agent`(TARS SQL agent 與產生圖表工具的 capability 閘門);vLLM `models.default` 佔位清單加入 `gemma-4-26B-A4B`。`.env` 無新必填值(僅新增可選的 `TARS_*_TIMEOUT_MS` 覆寫)。 | `1eacbe6e1`、`241a7e08d` |
