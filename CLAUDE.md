# LibreChat

## Project Overview

LibreChat is a monorepo with the following key workspaces:

| Workspace | Language | Side | Dependency | Purpose |
|---|---|---|---|---|
| `/api` | JS (legacy) | Backend | `packages/api`, `packages/data-schemas`, `packages/data-provider`, `@librechat/agents` | Express server — minimize changes here |
| `/packages/api` | **TypeScript** | Backend | `packages/data-schemas`, `packages/data-provider` | New backend code lives here (TS only, consumed by `/api`) |
| `/packages/data-schemas` | TypeScript | Backend | `packages/data-provider` | Database models/schemas, shareable across backend projects |
| `/packages/data-provider` | TypeScript | Shared | — | Shared API types, endpoints, data-service — used by both frontend and backend |
| `/client` | TypeScript/React | Frontend | `packages/data-provider`, `packages/client` | Frontend SPA |
| `/packages/client` | TypeScript | Frontend | `packages/data-provider` | Shared frontend utilities |

The source code for `@librechat/agents` (major backend dependency, same team) lives at
<https://github.com/LibreChat-AI/agents>.

---

## Integration with pwc_tars

This LibreChat instance serves as the **product shell (UI/UX layer)** for the `pwc_tars` platform at `/Users/liaopoyu/Downloads/pwc_tars`. pwc_tars already provides the heavy backend capabilities — LLM services, knowledge base, SQL agent — and LibreChat is the polished frontend wrapped around them.

- **pwc_tars is the source of truth** for authentication and user/account data. LibreChat integrates with it rather than reimplementing those capabilities.
- **pwc_tars tech stack**: Flask (Python) + PostgreSQL (SQLAlchemy) + JWT. Its auth entrypoint is `POST /api/auth/login`, which logs in by **`username`** (not email).
- **Integration target**: all future integrations connect to pwc_tars. Before building one, read the corresponding pwc_tars Flask route (`/Users/liaopoyu/Downloads/pwc_tars/backend/apps/routers/...`) and model (`.../apps/models/...`).
- **Integration pattern**: keep the LibreChat-side surface a thin JS wrapper in `/api` that calls into TypeScript logic in `/packages/api`. Do **not** swap LibreChat's MongoDB user store for PostgreSQL — every downstream feature (conversations, files, agents, balances, permissions) keys off the MongoDB `User._id`. Instead, verify against pwc_tars and provision a linked local "shadow" user.
- **Reference implementation — login** (the first integration): credentials are verified against pwc_tars (`packages/api/src/auth/tars.ts` → Flask `POST /api/auth/login`); on success a local MongoDB user is provisioned/synced (`provider: 'tars'`, linked via `tarsId`), then LibreChat issues its own JWT + refresh tokens. The session lasts as long as pwc_tars's own login token (sys_config `TOKEN_LIFETIMES`, read as `exp - iat` by `authenticateTars` and handed to `setAuthTokens` through `req.sessionExpiresIn`), fixed at login like pwc_tars's; with no readable token it falls back to `REFRESH_TOKEN_EXPIRY`. LibreChat hears of no pwc_tars deletion or email change, so before the shadow user is created or updated `claimTarsEmail` (`packages/api/src/tars/shadow.ts`) moves a shadow user of another pwc_tars id off the email to `<tarsId>@released.tars.local` (pwc_tars gives an email to one live account, so that user is a leftover; it keeps its data and is never linked to the new account) — without it the unique email index answers every sign-in of a re-created account with a 409; the share resolver (`tars/principals.ts`) does the same before creating a shadow user for someone who has not signed in yet. Mirrors the existing LDAP flow. Gated by the `TARS_AUTH_URL` env var. Key files: `api/strategies/tarsStrategy.js`, `api/server/middleware/requireTarsAuth.js`.

### LLM Gateway (`pwc_tars → LibreChat`, the one reverse-direction integration)

Most integrations are `LibreChat → pwc_tars` (auth, knowledge-base/domain/prompt CRUD, conversation mirror — all via `tarsFetch` in `packages/api/src/tars/*`, gated by `TARS_AUTH_URL`). The **LLM gateway is the opposite**: pwc_tars borrows LibreChat's models. LibreChat is a *passive* OpenAI-compatible endpoint here — it just serves whoever calls it; the decision to route through it lives entirely on the pwc_tars side.

- **Endpoint**: `POST /api/agents/v1m/chat/completions` (`v1m` = model passthrough, distinct from the agent endpoint `/api/agents/v1` where `model` is an agent_id). Here `model` is a **real `<provider>/<model>`** pair, e.g. `openAI/gpt-5.4-mini`, `anthropic/claude-...`, `google/gemini-...` (LibreChat has no model→provider reverse lookup, so the prefix is required). Standard OpenAI chat-completions body (`messages`, `stream`, `temperature`, ...). No agent pipeline — a bare ephemeral agent (no LibreChat-side tools, no system prompt).
- **Client-side tools**: the caller's own `tools` are supported and are what makes pwc_tars's tool-calling agents (`agent_core.runner`) work over the gateway. They are bound to the model as **schema-only definitions** (`toolDefinitions` → the SDK's event-driven ToolNode), so LibreChat never executes anything: the moment the model calls one, the `ON_TOOL_EXECUTE` dispatch is intercepted, the run is stopped, and the calls come back as `tool_calls` with `finish_reason: 'tool_calls'` for the caller to run and return as `role: 'tool'` messages. `tool_choice` accepts only `'auto'`/`'none'` (the graph binds tools without a forcing option, so `'required'`/named choices are rejected rather than silently downgraded), and caller tools are refused for a target agent that has tools of its own — a non-empty `toolDefinitions` would switch that agent's own tools to the same event-driven dispatch. Caller tool schemas go through the same content-protection inspection as the agent's own definitions, and on Vertex AI through the same schema reduction as every other tool (`reduceVertexToolSchemas`). Replayed `tool_calls` on Gemini 3+ on Vertex AI carry Google's `skip_thought_signature_validator` (`getVertexToolCallSignature`): Vertex 400s a tool loop's next step without a signature and the OpenAI wire format brings none back, so reasoning does not carry across the caller's steps. A provider failure after the stream has started is written as OpenAI's `{"error": {...}}` SSE object (then `[DONE]`), never as assistant text: every OpenAI SDK raises on that object, which is what lets pwc_tars's rate-limit handling (`is_rate_limit_error` on the message) see a 429 instead of recording the error sentence as a table task's answer.
- **How a caller invokes it** (e.g. a plain OpenAI client / LangChain `ChatOpenAI`): point `base_url` at `http://<host>:3080/api/agents/v1m` and set `model` to `<provider>/<model>`. Auth (LibreChat `.env`, `# LLM Gateway` block): `LLM_GATEWAY_ALLOW_UNAUTHENTICATED=true` (closed internal net; no key), OR `LLM_GATEWAY_SERVICE_KEY=<secret>` sent as `Authorization: Bearer <secret>`, else per-user remote-agent API keys. The gateway has its own JSON body cap, `LLM_GATEWAY_BODY_LIMIT` (default `50mb`, wired ahead of the app-wide 3mb parser in `api/server/index.js`): pwc_tars sends whole prompts through it, and a table task's map batch alone carries a knowledge base's worth of documents.
- **LibreChat key files**: `packages/api/src/agents/passthrough.ts` (parse `<provider>/<model>` + build the bare ephemeral agent via `loadEphemeralAgent`), `api/server/controllers/agents/passthrough.js` (thin wrapper), `api/server/routes/agents/passthrough.js` (mounted at `/v1m`), `api/server/routes/agents/middleware.js` (`gatewayServiceAuth`). Streaming/aggregation reuses `createAgentChatCompletion` in `packages/api/src/agents/openai/service.ts`.
- **pwc_tars side** (for context — lives in the pwc_tars repo): routing is **per-request, not global**. The Langflow `TarsAgent` component sends header `X-Use-Librechat-Gateway: true` → the `langflow-service` route calls `llm_factory.mark_gateway_request` → `LLMManager.__init__` (request thread) swaps `api_endpoint` to the gateway and prefixes the model. Gated by sys_config `FLAG_USE_LIBRECHAT_LLM` (master switch) + `KEY_LIBRECHAT_BASE_URL`. pwc_tars's own native services (message route) never send the header, so they stay direct-to-provider.
- **Caveat**: pwc_tars probes the gateway over IPv4; LibreChat's default `HOST=localhost` binds IPv6-only (`::1`) on macOS → `ECONNREFUSED`. Set `HOST=127.0.0.1` (same-host) or `0.0.0.0` (cross-host).
- **Setup**: `docs/TARS_INTEGRATION.md` §1.3 covers the `.env` values (`LLM_GATEWAY_*`, `HOST`); the gateway itself is documented here.

### TARS Vertex AI Gemini (`(enterprise)` models on the `google` endpoint)

pwc_tars marks a Gemini served by Vertex AI with `SysConst.VERTEX_MODEL_MARKER` in its `model_profile` name (`gemini-3.5-flash(enterprise)`, type `GOOGLE_VERTEX`), and the gateway receives those as `google/<name>(enterprise)`, so LibreChat runs them on the `google` endpoint rather than adding one. `initializeGoogle` routes any `isTarsVertexModel` name to Vertex and strips the marker only in the client's `modelOptions`; the conversation, the mirror and the nested tools keep the profile name pwc_tars matches on. `getTarsVertexClientOptions` holds the overrides in one spread (`GOOGLE_REVERSE_PROXY` / `GOOGLE_AUTH_HEADER` belong to the Gemini API and do not apply).

- **Credential**: the service account JSON in sys_config `KEY_VERTEX_AI_API` (`project_id`, `client_email`, `private_key`). pwc_tars's API-key form, or any other JSON, is reported once and hides these models. `GOOGLE_SERVICE_KEY_FILE` / `api/data/auth.json` (not in Docker images: mount it) is a fallback the picker never offers: with the row unset pwc_tars lists no Vertex model, so it serves only models pinned in `GOOGLE_MODELS`, and with an API key in the row also gateway calls for listed profiles. The project is the key's `project_id`, since a profile's endpoint can still hold the seed's `YOUR_PROJECT_ID`.
- **Location**: `GOOGLE_LOC`, else the one in the profile's `model_profile.endpoint` (where pwc_tars records a region chosen for compliance; `/locations/<x>` in the path, then a `<x>-aiplatform` host), else `global`. The client sends the service account's token to a host built from it, so `ENDPOINT_LOCATION_PATTERN` accepts only a location token. A location that cannot be known is refused rather than sent to `global`, pinned models included: anything else in that spot, or a failed read with no list cached (the next request asks again). With `GOOGLE_LOC` set nothing is read. A row with no endpoint, or a model neither list holds, still means `global`: pwc_tars hides every Vertex profile while the key row is unset, which is what a pinned model on the key file looks like. A name `get_model_list` holds with no row in the endpoint list is refused, after re-reading that list if it is the older one: both lists filter by health and age apart, so a regional profile cannot run on `global` in between. A regional model pinned in `GOOGLE_MODELS` while pwc_tars hides it is indistinguishable from the key-file case, so pin such a model with `GOOGLE_LOC` set.
- **Model list**: `withTarsVertexModels` appends the marked `get_model_list` names to `GOOGLE_MODELS` while that row holds a usable service account, on both paths that build the Google list: the full catalog (`loadDefaultModels.js`) and the per-endpoint one (`loadDefaultEndpointModels` in `endpoints/config/defaults.ts`) that the picker's `GET /api/models?endpoint=google` and agent validation read, and logs at info level when the result changes (available models, key source, project, masked `private_key_id`). `assertTarsVertexModel` refuses a marked name that is neither listed nor pinned, and fails closed when the list cannot be read: `/v1m`, `/v1` and the Responses API take any model string, and this one runs on the organization's credential. Per-user `sys_model_permission` stays a picker filter. With `GOOGLE_KEY=user_provided`, a Vertex service account alone also clears the endpoint's `userProvide` (`endpoints.ts`), so a saved agent pinned to a plain Gemini with no key of its own gets `NO_USER_KEY` and no set-key prompt.
- **Usage**: the client must send the bare id and LangChain reports it as `ls_model_name`, so `initializeGoogle` puts the profile name on the model's LangChain `metadata` (`tarsVertexModelMetadata`, never sent to Google) and `withTarsVertexUsageModel` re-tags usage from it in `contextualizeModelUsage`; `AgentClient` names the response message and the title's usage the same way. A call that inherits the metadata on another model (summarization, a subagent) keeps its own name.
- **Tool schemas**: Vertex 400s a request when any tool parameter lacks a `type` (pwc_tars's pydantic `Any` fields serialize as `{}`), and its client's converter throws on most unions. So `initializeAgent` ends with `reduceVertexToolSchemas`, and the gateway and the Responses API (`createClientToolHandoff`) do the same for a caller's own tools, which the Responses API also signs on replay (`signVertexToolCalls`); only `Providers.VERTEXAI` agents are touched, and `toolRegistry` never is. LangChain's converter names the second and later `functionResponse` of a parallel call after the previous tool, so `nameVertexToolResponses` (`agents/vertex.ts`, called by `initializeGoogle` for every Vertex client) wraps `ChatVertexAI`'s connections and renames them from the replayed calls; `agents/vertex.spec.ts` fails if an SDK bump breaks it.

Key files: `packages/api/src/tars/vertex.ts`, `packages/api/src/endpoints/google/initialize.ts`, `packages/api/src/agents/vertex.ts`.

### TARS MCP Gateway (pwc_tars MCP → LibreChat; pwc_tars is the sole MCP management surface)

pwc_tars's MCP `openapi` (Swagger import), `custom_api`, and `external` (real MCP servers over stdio / streamable_http, executed by pwc_tars) servers surface in LibreChat's MCP tool system via **per-server loopback MCP servers**: `POST /api/tars/mcp/:serverId` hosts a stateless streamable-http MCP server (real `@modelcontextprotocol/sdk` server) whose `tools/list`/`tools/call` proxy to pwc_tars's `/api/mcp` REST API — pwc_tars stays the source of truth (definitions, user/group permissions, per-user toggles/credentials, `mcp_logs` audit); only `builtin` is not proxied. When `TARS_AUTH_URL` is set, `withTarsMcpConfig` (now async) fetches the pwc_tars server list at base-config load and injects **one `mcpConfig` entry per enabled server, named `tars_<code>`** (helper `tarsMcpServerName`/`isTarsMcpServerName` in data-provider; name is a `normalizeServerName` fixed point), so each server is its own toggle in the chat dropdown/agent tools and LibreChat's entire MCP pipeline works with zero changes. pwc_tars down at boot → nothing injected + one-shot 60s retry (`tarsMcpInjectionFailed`); every LibreChat-proxied admin mutation (create/update/delete/sync, tool toggle, permission save/remove) calls `invalidateTarsMcpToolsCache()` + `invalidateConfigCaches()` so entries refresh immediately. The legacy aggregate `POST /api/tars/mcp` (single `tars` entry, `<code>__<tool>` names) remains for YAML-pinned setups (deprecated). Per-user scoping via `X-Tars-User-Id: {{LIBRECHAT_USER_ID}}` header → `User.tarsId` → pwc_tars `GET /available-tools?user_id=` (full permission stack pwc_tars-side: `sys_mcp_permission` grants to the user plus their *active* groups, unioned, `mcp_tool_ids: []` = whole server, disabled users/groups grant nothing; `mcp_tool_ids` whitelists; the user's own opt-in toggles and credentials in the domain-less `sys_user_mcp` row, `sys_domain_id IS NULL`; **no admin bypass** — role_id=1 sees only what is assigned too; no brain/domain is involved — `sys_domain_mcp` stays pwc_tars's own frontend's binding and LibreChat never reads it); unlinked users fail closed. Per-server tool names are **unprefixed** (final: `<tool>_mcp_tars_<code>`). The gateway lists every tool pwc_tars grants; the cap is applied **per turn** in `initializeAgent` by `selectRelevantTools` (`packages/api/src/agents/relevance.ts`, a port of pwc_tars `select_relevant_tools`): when the non-deferred MCP definitions across all servers (`tars_*` and workflow alike) exceed `MCP_MAX_TOOLS` (default 120, pwc_tars `SysConst.MCP_MAX_TOOLS`), they are ranked against the user message (`req.body.text`; IDF-weighted word overlap with CJK bigrams, load order when there is no message) and the least relevant overflow is dropped from both `toolDefinitions` and `toolRegistry` with a warning naming each dropped tool — native tools, actions and `defer_loading` tools never compete for the cap. Route auth is a gateway key (HMAC of `JWT_SECRET`, override `TARS_MCP_GATEWAY_KEY`), not JWT. pwc_tars gates its MCP mutations (server create/update/delete/test/sync, parse-openapi, tool edits, and every `/api/mcp/permission*` call, reads included) behind `@admin_required`, so the admin proxy calls them with `tarsFetch({ asUser: req.user.tarsId })`, which signs a 60s HS256 `{user_id}` bearer with `TARS_JWT_SECRET` (= pwc_tars `SysConst.DEFAULT_SECRET_KEY`; unset → those calls fail 503-before-send). custom_api / openapi tool fields may carry a fixed `value` (tool editor 「固定值」 column, variable list from `GET /api/tars/mcp/admin/system-variables`) with `{{TARS_CURRENT_LOGINID}}` / `{{TARS_CURRENT_USER_EMAIL}}` / `{{TARS_CURRENT_USER_ID}}`; pwc_tars hides bound fields from the tool schema and substitutes them per call from `/api/mcp/execute`'s `user_id`, so the gateway needs no change for it. **When TARS is enabled (`startupConfig.tarsMcpEnabled`), the native MCP management UI is hidden** (side-panel add/list, agent-marketplace "create MCP") — librechat.yaml servers (workflow) keep working — and the chat dropdown filters `tars_*` entries to those the user enabled (`useMCPServerManager` + `useTarsMcpUserSettingsQuery`; enforcement stays server-side). The shared `mcpConfig` carries every `tars_*` entry, so the three listings that hand it to a user (`GET /api/mcp/tools`, `GET /api/mcp/servers`, `GET /api/mcp/connection/status`) go through `filterVisibleTarsMcpConfigs` (`tars/mcp/user.ts`): only entries assigned to the user and opted in, fail-closed for unlinked accounts and when pwc_tars is unreachable; `AgentPanelContext.mcpServersMap` builds from the tools listing, so it also drops any `tars_*` entry `useMCPServerManager` hid, and the opt-in mutation refreshes all three. Sharing an agent never extends MCP access or knowledge-base chat access, so `createTarsAgentShare` (`tars/mcp/share.ts`, wired in `api/server/services/tarsAgentShare.js`) refuses a share target lacking what the agent uses: `guard` on `PUT /api/permissions/:resourceType/:resourceId` (agent and remoteAgent) checks the added or re-roled principals, `refuseNewBindings` in the agent update service (`refuseTarsBindings` in `updateAgent`, `agents/updates.ts`, passed by `updateAgentForRequest`) and the version-revert handler checks everyone already shared against newly added tools and knowledge bases newly picked or newly reached by a switch turned on. The knowledge half takes `tarsRequiredKnowledgeBaseIds` (data-provider: the picks of the switches whose tools the agent carries, so a pick left on a switch that is off asks nothing of anyone), asks pwc_tars `POST /api/km_permission/share_check` (`fetchTarsKnowledgeBaseShareCheck` in `tars/access.ts`; users on their own grants plus their enabled groups', groups on their own assignment only, admins not exempt, a disabled or deleted knowledge base is missing for everyone) and rides in the same refusal as `blocked[].knowledge_bases`, which `Sharing/gaps.ts` renders by name. Tool keys map to pwc_tars ids through `available-tools` with no `user_id`; pwc_tars `POST /api/mcp/share-check` (not admin-only: the sharer rarely is an admin) answers, users on their effective grants and groups on their own assignment only, every bound tool required (a whole-server binding means every enabled tool), opt-in ignored. Public and role shares cannot be checked person by person, so they are refused, and both agent share dialogs hide public sharing outright, MCP or not (`hidePublicSharing`; an already public agent keeps the toggle to turn it off). The Workflow half asks for someone else's personal projects whose flows the agent binds (`boundWorkflowProjects` in `langflow/access.ts`, from the registry; the shared account's projects and the server marker alone ask nothing), unless the agent's author owns the project, since viewing an agent its owner built already reaches the flows it binds (`findTarsIdByUserId`). `findWorkflowShareGaps` (`tars/workflow/gaps.ts`, read fresh rather than from the 30s access cache, so a failed read is a 503 and not a refusal) lets a user through as the owner, or with the project shared to them (directly or through an enabled group) while they have Workflow, and a group only with its own active share; admins are not exempt. Refusals ride the same `blocked` entry as `workflow_projects` with a `not_shared` or `no_workflow` reason, which `Sharing/gaps.ts` renders by project name. A remote-agent share of the owner's own agent is let through though runtime counts only agent shares. A refusal is 409 `TARS_MCP_SHARE_BLOCKED` with `blocked` or `TARS_MCP_PUBLIC_SHARE_BLOCKED`, 503 `TARS_MCP_SHARE_CHECK_UNAVAILABLE` when pwc_tars cannot answer; `McpShareBlocks` renders `blocked` in the dialog, `agentSaveShareError` in the agent save and restore toasts. A share that goes through also turns the agent's servers on in each person's My Tools, since pwc_tars defaults them to off and the gateway lists nothing until they are on (`tars/mcp/enable.ts`, through the same `GET`/`PUT /api/mcp/user-settings` the page uses, so pwc_tars needs no change): `enableOnShare` runs after the `PUT /api/permissions` response succeeds, for the `updated` principals the saved ACL holds (pwc_tars ids read from the database, a group expanded to its active members through the share directory), and `enableNewBindings` after an agent save or version restore, for everyone shared and only the servers that change added. A server needing personal credentials is never turned on this way, saved or not; the agent's tools switched off in `tool_config` are turned back on (every tool for a whole-server binding); failures are logged and never fail the share. An admin assignment does the same for the people it newly reaches: both permission saves (`POST .../permissions/save` and `.../permissions/server/save`) run through `createTarsMcpGrantEnable(...).saveThenEnable` (`tars/mcp/grant.ts`, wired in `api/server/services/tarsMcpGrantEnable.js`), which reads the grant overview (`GET /api/mcp/permission/principals`) before the save and again after it, and turns the whole server on for each user who holds it only afterwards (direct grant, or an active member of an enabled group, read from a refreshed share directory) without holding up the response; someone who already held it, even switched off, is left alone, people who join a group later are not reached, and a server needing credentials stays off. A server waiting on personal credentials (`awaitsTarsMcpCredentials`: required, none saved) counts as off everywhere a user is listed servers, whatever pwc_tars stores for the switch — `filterVisibleTarsMcpConfigs`, `getUserTarsMcpTools` (neither opted in nor offered as an opt-in) and the chat menu's `useMCPServerManager` filter — matching My Tools, which shows it switched off and locked; credential save/clear refresh the native MCP listings. Its per-tool selection (`useTarsMcpTools`) reads `GET /api/tars/mcp/user/tools` (`getUserTarsMcpTools`: opted-in servers from `available-tools?user_id`, assigned-but-not-opted-in ones from `user-settings` as pending opt-ins), whatever brain the chat is on. `/mcp-settings` is the **single MCP surface**, open to any pwc_tars-linked account (guard is `user.provider === 'tars'`, not admin — every admin endpoint is gated server-side by `requireTarsAdmin`, and the admin server-list query is disabled for non-admins so it is never requested). Tabs: **My Tools** (the user's own catalog — per-server/per-tool toggles and credentials, `/api/tars/mcp/user/*`; the only tab a non-admin sees, and their default), plus admin-only **Servers** (CRUD for all three types incl. external transport editor stdio/streamable_http, priority/tags, per-tool enable via `PUT /api/tars/mcp/admin/tools/:toolId`, parse-openapi, test/sync), **Permissions** (assign servers/tools to pwc_tars users and groups with the share dialog's `DirectoryPeoplePicker` + `SelectedPrincipalsList`; one picked target loads its own grants, several get a warning; save → `POST /api/tars/mcp/admin/permissions/save`, full overwrite per picked user/group — unchecked servers are removed; a partially selected server shows the shared `Checkbox`'s `indeterminate` dash; below, 「已設定權限的使用者與群組」 (`McpPermissionPrincipals`, `GET .../permissions/principals`) lists every principal with grants, disabled ones marked 已停用 and removable only via `DELETE .../permissions?user_id=|user_group_id=`; proxy in `tars/mcp/admin.ts`, pwc_tars logic in `apps/services/mcp/mcp_permission.py`, table `sys_mcp_permission`), **Logs** (`GET /api/tars/mcp/admin/logs`). `?tab=` deep-links a tab; unknown values (or admin tabs requested by a non-admin) fall back to the account's default (admin → Servers, user → My Tools). The MCP side panel's `TarsCard` is the one entry point (`/mcp-settings?tab=mytools`); it has no gear and there is no longer a "TARS Tools" dialog. **Per-user credentials are also reachable from chat**: `MCPSelect` / `MCPSubMenu` render a key badge (amber = required, green = set) on any `tars_*` entry whose server declares `requires_user_credentials`, opening `McpCredentialsDialog` from `ToolDialogs` (the badge row's single dialog host — the menus unmount on close). Both surfaces share `McpCredentialsForm` and read state from the same `useTarsMcpUserSettingsQuery` cache (exposed through `useTarsMcpTools`, so no extra request), and credential save/clear invalidates `tarsMcpUserSettings` + `tarsMcpChatTools` since pwc_tars re-syncs a server's tools once it authenticates. Frontend: `client/src/components/McpSettings/` (`McpSettingsView`, `McpUserToolsTab`, `McpServerModal`, `McpServerToolsPanel`, `McpPermissionsTab`, `McpPermissionPrincipals`, `McpLogsTab`), `client/src/components/Tars/{McpCredentialsForm,McpCredentialsDialog}.tsx`, `client/src/hooks/MCP/useTarsMcpTools.ts`, hooks in `client/src/data-provider/Tars/`. Key files: `packages/api/src/tars/mcp/{client,server,config,admin,user}.ts`, `api/server/routes/tars/mcp.js`, injection in `api/server/services/Config/app.js`. Setup needs nothing beyond `TARS_AUTH_URL` (`docs/TARS_INTEGRATION.md` §1.3); this section is the reference.

### OIDC-protected MCP servers (per-user sign-in; external servers connected directly, OpenAPI / custom API through the gateway)

A pwc_tars `external` server over `streamable_http` may use `connection_config.auth.type: 'oidc'`. pwc_tars keeps the definition and the assignments but executes nothing: it cannot hold a user's token, so `buildTarsOidcEntry` (`tars/mcp/oidc.ts`) injects an entry pointing at the **real server** with an `oauth` block and no gateway key, and LibreChat's native MCP OAuth stack handles authorization code + PKCE S256, encrypted token storage, refresh (rotation included) and the sign-in UI. The token never leaves LibreChat. Consequences: pwc_tars has no tool rows for it (tools come from each user's connection), so admin permissions are whole-server, the sync step does not apply, and `mcp_logs` has no rows. Users still choose tools in My Tools: `withTarsDirectTools` fills `tools` from the user's own catalog (`loadMCPServerCatalogs`, empty until they sign in) and the choice is stored in `sys_user_mcp.tool_config`, which pwc_tars returns as `tool_config` on `user-settings` (pwc_tars branch `feat/support_oidc_auth_mcp_server`; without it these switches read as on), under the upstream tool name. Admins open tools for everyone in the Servers tab (`McpDirectToolsPanel`, `GET`/`PUT /api/tars/mcp/admin/servers/:serverId/direct-tools`): the list is the admin's own catalog, so they must be assigned and signed in to see it, the choice is `enabled_tools` in the server's `tool_config`, and a tool not on that allow-list, including one the server adds later, stays off for everyone. The catalog read is bounded per server by `tars.directToolCatalogTimeoutMs` (default 10s, `readDirectCatalogs`), past which that server's tools read as empty, so an unresponsive server cannot hold up My Tools or the chat menu or blank another server's list; `tools_status` (`not_connected`, `none_opened`, `timeout`, `error`) tells both pages why a list is empty. `GET /api/mcp/tools` filters by `resolveTarsDirectToolFilter`, so the agent builder does not offer them either. `adminSyncTarsMcpServer` no-ops and `adminTestTarsMcpServer` re-runs discovery locally instead of asking pwc_tars to reach it.

**OpenAPI / custom API over OIDC** (pwc_tars branch `feat/oidc_openapi_mcp`): an `openapi` or `custom_api` server may also use `auth.type: 'oidc'`. Sign-in, token storage, refresh, ID Token checks and teardown are the same as above, but pwc_tars still executes the tools, so everything a gateway server has stays: tool rows from the spec (sync works, no token needed), per-tool assignment, My Tools switches, fixed values, `mcp_logs`. Its entry stays on the gateway and gains `requiresOAuth` + the same `oauth` block (`tarsOidcGatewayAuth` in `oidc.ts`, assembled by `buildTarsOidcServerEntry` in `config.ts`, which teardown reuses), and `recordTarsMcpOidcGateway` marks the server id. LibreChat's MCP client then sends the user's access token as `Authorization: Bearer` to the loopback gateway; `handleTarsMcpRequest` (`readGatewayAccessToken`, `server.ts`) answers 401 + `WWW-Authenticate: Bearer` for a marked server without one, or with a JWT whose `exp` has passed (read unverified: the API behind pwc_tars answers pwc_tars, so its 401 would never reach the MCP client, which only refreshes on a 401 of its own), which starts sign-in or a refresh, ignores the header for every other server, and passes the token to `executeTarsMcpTool` as `user_access_token`. pwc_tars pops that field before logging the request body, hands it to the executor only when the server's auth is `oidc` (never stored, masked in errors, never in `mcp_logs`), sends it as `Authorization: Bearer` over any LLM or static header, refuses the call without one (so pwc_tars's own chat cannot use these servers), hides an `Authorization` header parameter from the model, and skips the auth probe in the server test. `sealTarsOidcInput` keeps the rest of the connection config and requires `base_url`, held to https or the `mcpSettings` allowlist, since the token goes there (without it pwc_tars would take the host from the spec, unchecked; injection skips such a row too); the admin test runs discovery and then pwc_tars's own test, whose fields win. Teardown's identity uses `base_url` in place of `url`. The token is issued to the API, so the IdP must put the API in its `aud`. Anything that means "pwc_tars lists no tools for this server" checks `isTarsDirectOidcServer` / `isTarsDirectOidcSetting` (`type === 'external'`), and the client its twin in `McpSettings/oidc.ts`, rather than the auth type alone.

**Access**: nothing downstream enforces the assignment, so `assertTarsDirectMcpAccess` (`tars/mcp/access.ts`; assignment + opt-in, fail-closed, cached as briefly as the tool cache and dropped by `invalidateTarsMcpToolsCache`) runs in `MCPManager.callTool`, `discoverServerTools` and `getUserConnectionForTarget`, and `resolveMCPOAuthTarget`'s `canUseServer` covers OAuth initiation and callback. An OIDC entry is recognized by `tars_*` + an `oauth` block, which also covers the gateway entries of OIDC APIs (above): for those the guard checks assignment + opt-in only, and the per-tool switches stay pwc_tars's. `configureTarsMcpAccess` resolves `tarsId` for the background reconnect path, which only carries `{ id }`. Share checks treat any bound tool as the whole server (`recordTarsMcpDirectEntry` → `share.ts`). A tool the admin has not opened or the user switched off in My Tools is refused the same way (`toolName` on the guard) and dropped from the turn's definitions by `dropDisabledTarsDirectTools` in `initializeAgent`. A revoked user's cached tool definition can still reach the model for up to the cache window; the call itself is refused. Unassigning a user keeps their tokens, since nothing can use them while the assignment is gone.

**Teardown** (`tars/mcp/teardown.ts`, wired in `api/server/services/tarsOidcTeardown.js`): tokens are stored under the entry name, which outlives the row, so a later server with the same code would inherit them and send them to its own URL. Deleting a server (single or batch) or changing its URL, issuer, client ID or code, or moving it off OIDC, disconnects every token holder, revokes at the provider and deletes the local tokens, through the native `cleanupDeletedMCPServerOAuthUsers`. Those users sign in again. It runs after pwc_tars commits, so a failure is logged and does not fail the save; `readTarsOidcTeardownTargets` runs first, so a pwc_tars that cannot answer stops the change.

**Saving** (`sealTarsOidcInput`, on the admin proxy, so pwc_tars never sees the secret): issuer discovery through the hardened fetch (no redirects; private addresses need `mcpSettings.allowedAddresses`, or `allowedDomains` when that list is set, since it then replaces the address exemption), document `issuer` must equal the configured one exactly, a provider listing its capabilities must include `code`, S256 and an asymmetric ID Token algorithm, endpoints pinned from discovery and any caller-supplied ones dropped, `client_secret` stored as `client_secret_enc` (`encryptV3`, so `CREDS_KEY` must match across instances) and never returned (`redactTarsOidcServer` → `has_client_secret`). A blank secret keeps the stored one only while the issuer is unchanged. Every field refuses `${...}` and `{{...}}`, since `processMCPEnv` would otherwise expand env vars and user tokens into them, and static headers are refused; because a row can also be written from pwc_tars's own UI, `buildTarsOidcEntry` re-checks the type, placeholders and URLs at injection, carries no stored headers into the entry, and skips what fails rather than falling back to the gateway (the MCP domain allowlist is enforced when the connection opens). `https` is required unless the operator allowlisted that host. A blank scope becomes `openid offline_access` when discovery lists `offline_access` (else `openid`), since without a refresh token every expiry means a new sign-in; the server test warns (`refresh_token_expected: false`) when one is not expected. Refresh token lifetime and reuse detection are IdP settings discovery cannot report.

**ID Token** (`mcp/oauth/idToken.ts`, on when `oauth.oidc_issuer` + `oidc_jwks_uri` are set, which every injected OIDC entry has; trusted config only, refused on user-managed servers, and requires pre-configured endpoints): the authorization request carries a per-attempt `nonce`; `completeOAuthFlow` verifies the ID Token before anything is persisted, so a missing or invalid one stores no token. Signature via the pinned JWKS over the hardened fetch, asymmetric algorithms only (never `none`, never HS*), `iss`, `aud`, `azp`, `exp`, `iat`, `sub`, `nonce`, 60s clock tolerance. A refresh response's ID Token is held to §12.2 (same `sub`, nonce may be absent) in `checkRefreshedIdToken`, and may be omitted; when the signing keys cannot be read during a refresh the response is kept with a warning and the previous `sub`, because the provider has already rotated the refresh token (a sign-in in the same state fails and stores nothing). The token itself is never kept; only `id_token_subject`, in the access and refresh rows' metadata. The IdP identity is not bound to the pwc_tars account. EdDSA, encrypted ID Tokens and `private_key_jwt` are unsupported.

With a single LibreChat process `oauthRefreshCoordination` is unnecessary (`inflightRefreshes` coalesces). Injected entries leave it off; more than one process with a rotating IdP needs it set in `buildTarsOidcEntry`, plus Redis. The provider's redirect URI is `{DOMAIN_SERVER}/api/mcp/tars_<code>/oauth/callback`, shown in the server form. pwc_tars's own chat cannot use these servers (it would connect without credentials).

### MCP file output (tool files → reply attachments)

A file an MCP tool returns — a binary resource `blob`, `audio`, a Workflow `resource_link`, or a text body whose type `tars.mcpFiles.textTypes` lists (default CSV / `application/csv` / TSV) — is saved as an attachment of the reply (`FileContext.mcp_tool`, stored under `uploads`, downloadable, in 我的檔案), from any MCP server: direct (yaml, OIDC, workflow) or pwc_tars-proxied. `formatToolContent` (`mcp/parsers.ts`) puts them on the artifact's `mcp_files` (`mcp/files/artifact.ts`; inline image blobs keep the image route; a typed text body is only a `candidate`, an untyped one never is, so a `read_file` leaves no attachment; resources marked `tars/attachment` (`isAttachmentResource`) and Workflow `resource_link` attachments (`toResourceLinkFileArtifact`, images included, `_meta` never exposed in model text) are collected for unrecognized providers such as vLLM too while those providers still receive plain `parseAsString` text). For Workflow (Langflow) servers, `withWorkflowMcpConfig` (`langflow/config.ts`) injects `x-tars-output-file-ref: 1` when `VITE_LANGFLOW_URL` and `LANGFLOW_API_KEY` are configured so Langflow returns lightweight `resource_link`s carrying a 10-minute HMAC-signed relative path (`_meta['tars/workflowFile']`) instead of base64 over SSE; older Langflow instances or clients without the header fall back seamlessly to inline base64 (3.5MB SSE-safe cap). `attachMCPFileOutputs` (`mcp/files/tool.ts`, wrapped around every loaded MCP tool's `func` right after `attachWorkflowFiles` in `handleTools.js`) applies `tars.mcpFiles` (`enabled`, `maxBytes` default 50MB, `maxTotalBytes` default 100MB, `downloadTimeoutMs` default 60s, `maxTextChars` default 30k, `textTypes`): passes `createWorkflowOutputFileFetcher` (`langflow/outputs.ts` — pinned to `resolveLangflowOrigin()`, strict path regex, `redirect: 'manual'`, streaming byte cap, system `x-api-key`) **only** to Workflow MCP tools (`isWorkflowMcpServerName`), keeps the listed text types and anything marked `tars/attachment` (`MCP_ATTACHMENT_META_KEY`), drops what is over per-file or total limits, reads PDF / Office / ODF text (and small UTF-8 text files ≤2MB, with stored `record.text` capped well below MongoDB's 16MB BSON limit) into the tool result, and tells the model where each file went. `saveMCPToolFiles` (`mcp/files/save.ts`, never saving an unaccepted candidate or an unfetched `downloadPath`) persists them directly from raw `Buffer` (skipping base64 round-trips; `withFileBuffer` keeps `buffer` non-enumerable, since a checkpoint or `JSON.stringify` of the artifact would expand it about 14 times and exhaust the heap) in both tool-end callbacks (`createToolEndCallback` and `createResponsesToolEndCallback`) through `saveToolFileBuffer` (`services/Files/process.js`, storage only). Inline (non-Workflow) MCP servers remain bounded by their transport, base64 included: 16MB per HTTP response (`MCP_STREAMABLE_HTTP_MAX_RESPONSE_BYTES`, 5MB SSE line) and 10MB per stdio message (the SDK's `ReadBuffer`). A tool that answers with a **download link** instead of the file (a `resource_link`, or an http(s) URL in its text or JSON, from any MCP server) gets the file attached too, from every host by default (`tars.mcpFiles.links`: `enabled` default on, `allowedDomains` empty = every host or a list to narrow it, `allowedAddresses` for intranet hosts, `maxLinks` default 5): `findMCPFileLinks` (`mcp/files/links.ts`) picks the links from the model text, `processMCPFileOutput` fetches them at once through `createMCPLinkFetcher`, without credentials, holding every redirect hop to `isActionDomainAllowed` plus a connect-time SSRF lookup, so a private address is refused unless `allowedAddresses` exempts it, and keeping only a file response (`Content-Disposition: attachment`, or anything but HTML, JSON or an image) under the same byte caps (shared reader `mcp/files/read.ts`); a kept link is replaced in the model text by `[attached file: <name>]` so the model does not hand the user a link the browser may not open. A relative link cannot be resolved here, and a link that needs the user's own session fails and stays a link.

pwc_tars keeps a result's structure (`apps/services/mcp/mcp_content.py`): images and files are placeholders in `result` and parts in a `content` field of `/api/mcp/execute`, capped at `MCP_FILE_CONTENT_MAX_BYTES` (default 10MB, all files of one result together, the rest described with the reason). The gateway (`tars/mcp/client.ts`) sends `relay_files: true`, which also relays text files — a text resource with a type, and an HTTP response that is `MCP_TEXT_FILE_TYPES` (default CSV / TSV) or `Content-Disposition: attachment` (marked `tars/attachment`) — as parts with a placeholder in `result`, so their body reaches the model once; `mcp_logs` keeps the inline text (`log_data`). Without the flag (pwc_tars's own chat) text stays inline as before. `tars/mcp/server.ts` relays every non-text part the MCP schema accepts.

### Workflow attachments and Excel 資料分析 (LibreChat → Langflow)

A Workflow (Langflow) tool call carries the conversation's attachments as signed refs in the reserved `__librechat_files` argument (`attachWorkflowFiles`, `langflow/files.ts`; `tars.workflowFiles`: `enabled`, `maxFiles`). Langflow downloads each through `GET /api/tars/files/:fileId` (scope `workflow`), stages it into the flow's storage, and hands it to Chat Input's Files only for a flow that opted in (Files field on Chat Input). Excel workbooks (xlsx / xls) go too, as the original file, unless `tars.workflowFiles.spreadsheets: false` (default on, so librechat.yaml needs nothing; deploy langflow_tars with Excel 資料分析 first); the route refuses one over `spreadsheetMaxBytes` (default 15MB) with 413, and the flow runs without it. CSV was always sent. Each ref carries `call` (the LLM tool-call id, also `&c=` on the URL, unsigned and log-only) so one call can be followed through both sides' logs: LibreChat `[langflow/files] call=… sending N attachment(s)` / `[tars-files] call=… served|refused`, langflow `[tars-files] call=… staged as …` and `[tars-excel] call=…`. Filenames, sheet names, SQL and schema are logged at info (SQL / schema clipped to 2000 chars); cell values and query results never are, apart from literals the model writes into its SQL.

On the Langflow side (repo `langflow_tars`, `lfx/base/tars/{spreadsheets,excel_parse,context}.py`) the files become two tools, 「查看表格內容」 `excel_list_tables` and 「查詢表格資料」 `excel_run_query`, either through the Agent's 「Excel 資料分析」 switch (advanced, default on; it stands down when the component below is already connected) or the standalone 「Excel 資料分析」 component (`files_ingestion/excel_analysis.py`, Tool Mode). Format is sniffed from the bytes (an xlsx named `.xls` works; an HTML or XML "xls" export is refused with a hint to re-save it), parsing runs in a child process with a timeout and cell / sheet / row / zip-size caps, and queries run in a locked DuckDB (no external access, no extensions, `lock_configuration`) that accepts one `SELECT` only (dynamic `PIVOT` allowed), with a timeout, a memory limit and fetch / result-row / result-char caps. Its env lives under `TARS_SPREADSHEET_*`. Neither tool raises: a file that cannot be loaded or a failed query answers the model with the reason and the `call` reference, parallel queries each get their own DuckDB cursor, and if equipping fails the Agent runs with its other tools. pwc_tars is not involved. The Agent's switch also reads the newest spreadsheets attached earlier in the session from the chat history it already loaded (`TARS_SPREADSHEET_MAX_HISTORY_FILES`, default 5, `0` disables, newest copy of a name wins), so a follow-up needs no re-upload, and the tool descriptions name the files (a Playground upload's `YYYY-MM-DD_HH-MM-SS_` prefix dropped), since nothing else tells the model a spreadsheet is attached. With the switch off, an attached spreadsheet leaves an 「Excel 資料分析」 entry in the Agent's logs saying why it went unread. The 「Excel 資料分析」 starter template (`Excel Data Analysis.json`) ships Chat Input's Files field open and wired straight to the Agent.

### TARS SQL Agent (LibreChat → pwc_tars, a native LibreChat tool)

pwc_tars's SQL agent is a **first-class LibreChat tool**, not an MCP server: `Tools.sql_agent` / `AgentCapabilities.sql_agent` / `PermissionTypes.SQL_AGENT` / `ephemeralAgent.sql_agent`, gated by `interface.sqlAgent` and constructed in `handleTools.js` beside `web_search` and `execute_code`. It shows in the chat tools menu as 「資料庫查詢」 (`Database` icon) with its own composer badge and pin, exactly like web search. Available whenever `TARS_AUTH_URL` is set.

One tool, `sql_agent({ question, knowledge_base_id? })` → `POST /api/langflow-service/sql`. Its reachable databases are resolved **per request** and written into the tool's own description, which removes the usual list-then-query round trip: a brain binding one database needs no `knowledge_base_id` at all, and a brain binding several advertises them by name. Scoping mirrors pwc_tars's own chat path (`message/routes.py` resolves a database from the domain's `knowledge_base_ids`, not from everything the user can see): the candidate set is the `has_sql_database` knowledge bases of `listTarsScopedKnowledgeBases` (the user's chat list narrowed to the active 專用腦's knowledge bases), and the same set authorizes the call. pwc_tars owns the whole text-to-SQL loop (schema prompt from the KB↔database binding's `llm_table_info`, read-only guard, row formatting); LibreChat only bounds which knowledge base may be asked (fail-closed for unlinked accounts) and relays the answer, so the markdown table plus the SQL used flows back into the normal agent loop and composes with every other tool.

`sql_agent` costs **two** LLM calls: the chat model decides to call the tool, then pwc_tars's nested loop writes and runs the SQL. The nested loop runs on the **same model the chat turn is on** — being a native tool, `handleTools.js` reads `agent.model` and `req.body.domain_id` straight off the request, so no side channel is needed. The model is matched against pwc_tars `model_profile` names — the same whitelist `ModelSelectorContext` filters the picker by, so the picker can only produce a match — and unmatched models (saved agents and assistants bypass that filter; it also fails open while pwc_tars is down) fall back to pwc_tars's default sys_model rather than letting pwc_tars 400 the call — there is no LibreChat-side model pin, both ends of that decision are pwc_tars's. Every call logs `[tars-sql] kb=… requested=… used=… tokens=… via=…` at debug level, where `used` is what pwc_tars reports it actually ran.

The pwc_tars service key is read from the `KEY_LANGFLOW_API_KEY` sys_config row — pwc_tars validates the whole `/api/langflow-service` blueprint against that single row, so there is no LibreChat-side override. The nested loop's own LLM **always** goes back through LibreChat's gateway (`X-Use-Librechat-Gateway: true` plus `X-Librechat-User-Id`, so the quota lands on the acting user) — pwc_tars hosts the tools but carries no models of its own; its `FLAG_USE_LIBRECHAT_LLM` sys_config switch is the only remaining gate. Other env: `TARS_SQL_AGENT_TIMEOUT_MS`. Key files: `packages/api/src/tars/sql/{client,tool}.ts`, construction in `api/app/clients/tools/util/handleTools.js`, capability gate in `api/server/services/ToolService.js`, equipping in `packages/api/src/agents/{load,added}.ts`, UI in `client/src/components/Chat/Input/{SqlAgent,ToolsDropdown}.tsx` + `BadgeRowContext`. **No pwc_tars-side change is required** — `/api/langflow-service/sql` already exists for Langflow. In the saved-agent builder (工具庫 → 原生) 知識庫檢索 / 資料庫查詢 / 產生圖表 / 產生檔案 are builtin cards that persist the switch's `tars_*` tools (`TARS_SWITCH_TOOLS` in data-provider) in `agent.tools`, each card independent, rather than the nested-loop tool (`items/tars.ts`); `filterAuthorizedTools` keeps them via `isPersistableTarsTool`. Scope: each card picks the knowledge bases its tools reach (`agent.tars_knowledge_bases`) and the agent binds no 專用腦 — see "TARS knowledge-base access" below.

---

### TARS RAG Agent (LibreChat → pwc_tars, a native LibreChat tool)

pwc_tars's RAG (knowledge-base retrieval) is a **first-class LibreChat tool** at the same level as `sql_agent`: `Tools.rag_agent` / `AgentCapabilities.rag_agent` / `PermissionTypes.RAG_AGENT` / `interface.ragAgent` / `ephemeralAgent.rag_agent`, constructed in `handleTools.js` beside the SQL agent, shown in the chat tools menu as 「知識庫檢索」 (`BookOpen` icon) with its own composer badge and pin. Available whenever `TARS_AUTH_URL` is set and `rag_agent` is listed in librechat.yaml capabilities.

One tool, `rag_agent({ question, knowledge_base_ids? })` → `POST /api/langflow-service/rag`. Its searchable knowledge bases are the ones the active 專用腦 binds that the user may use in chat (`km_permission`), resolved per request by `listTarsScopedKnowledgeBases` (`packages/api/src/tars/scope.ts`, the shared scoped listing `sql_agent` filters `has_sql_database` on top of; see "TARS knowledge-base access") and written into the tool's description plus the `rag_agent` runtime context. Empty `knowledge_base_ids` searches all of them; an id outside the scope refuses the whole call rather than silently narrowing it; unlinked accounts fail closed. pwc_tars owns retrieval, reranking and the cited answer (source file names inline), and the nested run's trace comes back as the same `tars_trace` attachment the other capability tools attach. Model matching and the gateway headers are the same as `sql_agent`; env `TARS_RAG_AGENT_TIMEOUT_MS` (default 240s). Key files: `packages/api/src/tars/rag/{client,tool}.ts`, `packages/api/src/tars/scope.ts`, UI `client/src/components/Chat/Input/RagAgent.tsx` + `ToolsDropdown.tsx`. **No pwc_tars-side change was required** — `/api/langflow-service/rag` already existed for Langflow.

### TARS knowledge-base access (management list vs chat list)

pwc_tars keeps two lists per knowledge base, and LibreChat never lets one stand in for the other:

- **Management list** — `knowledge_base.allowed_user_ids` / `allowed_user_group_ids`. Only a pwc_tars admin may change it: pwc_tars's API does not check, so the update proxy refuses those fields from anyone else (`forbiddenTarsKnowledgeBaseFields`, `tars/knowledge.ts`). A place on it, directly or through an *enabled* group, opens 知識庫清單 (`kb.list`) without a role grant. `fetchTarsManagedKnowledgeBases` (`tars/managed.ts`, pwc_tars `GET /api/km_permission/managed_knowledge_bases`, `all: true` for an admin) is cached 60s per user and dropped by `invalidateTarsManagedKnowledgeBasesCache` whenever this proxy creates, updates or deletes a knowledge base; a change made elsewhere (pwc_tars's own page, a group membership) lands within the TTL. The menu is read per request, not at login: `resolveTarsAdminMenuKeys` (`tars/access.ts`) adds `kb.list` to `tarsAdminMenuKeys` in `GET /api/user` and the token refresh, and `requireTarsMenuAccess` awaits `canUseTarsAdminPageNow`, so a page reload shows a change and the API fails closed while pwc_tars cannot answer.
- **Chat list** — pwc_tars table `km_permission`, edited by an admin or one of that knowledge base's managers (`GET` / `PUT /api/tars/knowledge-bases/:id/chat-permissions`, sent `asUser`; a save drops the cached scopes). It alone decides who may use the knowledge base in chat: an empty list means nobody, admins are not exempt, and the management list grants nothing here. Whoever an admin newly adds to the management list in the dialog joins the chat list too (taking someone off the management list leaves the chat list alone, and managers from before the edit are not added); the chat list stays separately editable. UI: the knowledge-base dialog's 管理權限 (n) / 聊天使用 (n) tabs (`Admin/Tars/Knowledge/{Permissions,Access}.tsx`, on the Audit `Picker`), and both counts as list columns.
- **Every 知識庫清單 route checks the knowledge base it touches**, not only the menu: `requireTarsKnowledgeBase` (target read by `tarsKnowledgeTargetOf` from `:id`, `:docId`, `:chunkId`, `:websiteId` and the ids in the body or query) on `routes/tars/{knowledge,datasets}.js`, `requireTarsScheduleAccess` on `routes/tars/schedules.js`. Named datasets map to their knowledge bases through pwc_tars `POST /api/km_permission/resource_owners`: outside → 403, unknown → 404, pwc_tars down → 503. Each path gets its own `router.use` layer, since an Express 5 path array runs the layer only for the first pattern that matches; `router.param` is not used.
- **Chat scope** — `listTarsScopedKnowledgeBases` (`tars/scope.ts`) is the one authorization set for every knowledge-base capability (the built-ins, `sql_agent`, `rag_agent`, the table task): the chat list (pwc_tars `GET /api/km_permission/chat_knowledge_bases`, enabled bases only, with `has_sql_database`) narrowed by a `TarsKnowledgeScope` — a saved agent's picks for the tool's switch (`{ knowledgeBaseIds }`; empty reaches nothing and sends no request), else the active 專用腦's knowledge bases (a plain id), else nothing narrows it.
- **通用腦 reaches the general knowledge base alone** — a plain scope of `TARS_GENERAL_DOMAIN_ID` (100) skips the chat list and the brain's own `knowledge_base_ids`: `listTarsScopedKnowledgeBases` asks `chat_knowledge_bases?general=true`, which pwc_tars answers with `SysConst.GENERAL_KNOWLEDGE_BASE_ID` (`kmgeneral`, 通用知識庫) for every active user, enabled bases only, no assignment needed, whatever else is bound to 通用腦. Every `/api/langflow-service` call made in that scope sends `X-TARS-Access-Mode: general` (`tarsAccessModeOf`, carried as `accessMode` on `LangflowRequestOptions`), and pwc_tars `access.reachable_knowledge_bases` then authorizes `kmgeneral` alone. Elsewhere — other brains, a saved agent's picks, the agent builder's chat list, share checks — `kmgeneral` is an ordinary knowledge base on `km_permission`. A turn with no `domain_id` still reaches the whole chat list. Both ends ship together: an older pwc_tars ignores `general` and answers the whole chat list. pwc_tars side: `general_knowledge_bases_for` in `apps/services/km_permission.py`.
- **通用腦 is everyone's** — `fetchTarsDomainsForUser` (`tars/domains.ts`) appends 通用腦 (`get_domains?id=100`) when no role of the user binds it, so the chat header (通用腦 + My Agents) shows for every linked account, and `injectTarsDomain`, plugin tools and prompts, all resolved through that list, treat it as granted; a failed read leaves it out. pwc_tars itself needs no change: conversations, messages and the general knowledge base never check the role → brain binding.
- **Saved agents pick knowledge bases per tool and bind no 專用腦** — `agent.tars_knowledge_bases` (`{ rag_agent, sql_agent, chart_agent, file_agent }: string[]`, `TTarsAgentKnowledgeBases`) replaced `tars_domain_id`, and existing agents were not migrated. In the builder each TARS card picks from the editor's own chat list (`ItemDialog/sections/TarsKnowledge.tsx`, `GET /api/tars/chat-knowledge-bases`): 知識庫檢索 several, 資料庫查詢 one, 產生圖表 / 產生檔案 several or none, the last three databases only (`TARS_DATABASE_SWITCHES`, `TARS_SINGLE_KNOWLEDGE_SWITCHES`, `TARS_REQUIRED_KNOWLEDGE_SWITCHES` in data-provider `src/tars.ts`). 知識庫檢索 and 資料庫查詢 cannot be saved without a pick (toast). A pick the editor cannot use, made by someone else, stays listed as 「（無權限）」 and can be removed. The server checks the shape (`agents/validation.ts`: strict, `sql_agent` at most one). Per turn, ToolService and `handleTools.js` pass `tarsAgentKnowledgeBasesOf(agent)` (undefined for an ephemeral agent, which still follows the chat's brain), and `injectTarsDomain` skips saved-agent turns (`isTarsSavedAgentChat`). Deleting a knowledge base through LibreChat pulls it from every agent's picks (`removeTarsKnowledgeBaseFromAgents`, as the system tenant).
- **Prompts** — the chat's 我的提示 (composer panel, `/` commands, side panel) comes from `GET /api/tars/prompts/chat?knowledge_base_ids=&agent_id=` (`fetchTarsChatPrompts`, hook `useTarsChatPrompts`): the selected agent's own prompts (pwc_tars `prompt_to_agent`, only when the user may view the agent, `resolveTarsChatPromptAgent`; grouped under the agent's name), those of its 知識庫檢索 picks the user may use in chat, then personal prompts. There is no 專用腦 tier. An agent's prompts are managed on `/prompts/agent/:agentId` (opened from the builder's 提示詞 section) through `/api/tars/prompts/agent/:agent_id`, which requires edit access to the agent; the generic prompt routes strip any `agent_id`, and deleting an agent drops its prompts (`forgetTarsAgentPrompts`, `withTarsAgentPromptCleanup`).
- Still on 專用腦, to move later: plugins (`domain_functions`, no longer editable from LibreChat), 通用腦's description (the chat's `promptPrefix` and landing blurb, likewise), token quota and the prompt management page. The 專用腦 admin page is gone (roles' leftover `admin.domains` key is ignored through `ADMIN_MENU_KEYS`); its `/api/tars/domains` admin proxy routes stay until the cleanup.
- **Canceling a document group's import** — 「取消匯入」 (the group row's ⋯ menu; the group's document dialog while files are unfinished) calls `POST /api/tars/knowledge-bases/:id/file-systems/:fsId/cancel` → pwc_tars `POST /api/dataset_file_system/cancel_import`, which marks the association canceling (`status` 2, `TARS_FILE_SYSTEM_LINK_CANCELING`), so every download and processing step stops at its next checkpoint, and answers 202 while a background thread removes its vectors, documents, chunks, files and schedules, then the association. pwc_tars picks up a removal a restart cut short (`run_orphan_recovery`). The datasets query polls while a group is importing (`is_importing`) or canceling. Every import is sent with `background: true`, picked files included, so the row to cancel from exists from the first file on.

pwc_tars side: `apps/models/km_permission.py`, `apps/services/km_permission.py`, namespace `/api/km_permission` (`assignments`, `assignments/save`, `chat_knowledge_bases`, `managed_knowledge_bases`, `resource_owners`, `share_check`), DDL `sql/3_update_sql/before_20261109/create_km_permission.sql`.

### TARS built-in tools (`tars_*` — the chat model drives pwc_tars's tools one call at a time)

The chat switches 知識庫檢索 / 資料庫查詢 / 產生圖表 / 產生檔案 and attached spreadsheets no longer hand the question to a nested pwc_tars loop. They mount pwc_tars's **built-in agent tools directly** — `tars_knowledge_search`, `tars_sql_schema` + `tars_sql_query`, `tars_create_chart`, `tars_data_schema` + `tars_data_query`, `tars_workbook_layout` (only with an .xlsx attached: shows its cells so `tars_generate_file`'s `base_file` can fill the original layout), `tars_table_task` (spreadsheets + knowledge search), and `tars_generate_file` (PDF / Word / Excel / PPT) on its own 產生檔案 switch — `file_agent` (capability, `PermissionTypes.FILE_AGENT`, `interface.fileAgent`, `ephemeralAgent.file_agent`), never implied by the other switches or by spreadsheets (map `TARS_BUILTIN_TOOLS`, switch→tools `TARS_SWITCH_TOOLS`, both in data-provider `src/tars.ts`) — each calling `POST /api/langflow-service/tools/<name>` once, no pwc_tars loop and no pwc_tars prompt. **LibreChat's model runs the loop** with LibreChat's own model settings (thinking included), so every step streams into the chat as its own tool call. Why: the nested `tars_agent` loop cost two full LLM layers per question — pwc_tars's model searched 2–4 times and wrote the whole answer, unstreamed, then LibreChat's model rewrote it (56s for a plain RAG question, vs ~3s for one `knowledge_search` call and ~15s end to end direct).

- **Definitions** come from pwc_tars's own tool manifests (`GET /api/langflow-service/tools`, `kind: 'builtin'`, cached with the plugin manifests in `tars/plugins/client.ts`), so pwc_tars stays the source of truth for descriptions and schemas. LibreChat adds the scope arguments pwc_tars binds per call from `context`: `knowledge_base_ids` (narrow) on tools whose `context_fields` take knowledge bases, `database_knowledge_base_id` on those that take a database. `resolveTarsBuiltinTools` primes the cache before the definition registry (`getTarsBuiltinDefinition`) reads it; pwc_tars down → the tools are simply not equipped.
- **Scope is enforced here** — pwc_tars's direct tool route trusts whatever `context` names. Knowledge bases = the user's chat list narrowed to a saved agent's picks for the tool's switch or, without a saved agent, to the active 專用腦's (`scopeOf` in `tars/tools/tool.ts` → `listTarsRagKnowledgeBases`; an id outside refuses the call), database = the scope's only one or the one the model names (several + none named → refused), spreadsheets = the thread's csv/xlsx/xls uploads (sent as signed `data_file_refs`, see the spreadsheet section), unlinked accounts fail closed. On a saved agent 產生圖表 / 產生檔案 reach their own picked databases; without one they reach the database only when 資料庫查詢 is on this turn (`agent.tools` carries `tars_sql_query`). `tars_table_task` keeps following the chat's 專用腦 (∩ the chat list).
- **Wiring**: `tarsToolsForToggles` (`load.ts` / `added.ts`) and `withTarsSpreadsheetTools` (`initialize.ts`) in `tars/tools/names.ts`; `ToolService.js` gates each on pwc_tars listing it plus its switch's capability (`tarsBuiltinToolCapability`) and adds `toolContextMap.tars_tools` (`buildTarsToolsContext`: pwc_tars's own per-tool guide, read off each manifest's `guide` — the name-free `prompt.TOOL_GUIDE_*` bodies pwc_tars's chat composes into `INSTRUCTION_AGENT_TOOL_GUIDE_BY_TOOL`, so the wording has one source; tools sharing a guide are listed together and pwc_tars tool names inside it are renamed to `tars_*` — plus the reachable knowledge bases / databases). `ToolService.js` passes its `checkCapability` into `resolveTarsBuiltinTools`, which does the capability gate itself; `handleTools.js` builds instances with `createTarsBuiltinTool`. Timeouts reuse `TARS_AGENT_TIMEOUT_MS` / `TARS_TABLE_TASK_TIMEOUT_MS` (long-running manifests); every TARS capability's default comes from `TARS_CAPABILITY_DEFAULT_TIMEOUT_MS` / `TARS_TABLE_TASK_DEFAULT_TIMEOUT_MS` in `tars/langflow/client.ts`.
- **UI**: each call returns `content_and_artifact`; the artifact rides the existing `tars_trace` attachment as `{ trace: [], step }` (`TTarsToolStep`: pwc_tars summary, source files with chunk counts + excerpt, relayed chart/file links, capped output), so `callbacks.js` needed no change. `TarsToolCall.tsx` (routed by `isTarsBuiltinToolName` in `Part.tsx`) reads the streaming args into the label — 「正在檢索知識庫 · 台北 成田 班機」 — and settles into 「已檢索知識庫 · 9 段內容 · 2 份文件」, expanding to the sources, the SQL, a rendered result table, or the chart. While a run streams the card is folded into upstream's activity group, so `live.ts` `toolCallLine` has one TARS branch (`getTarsToolLine`, shared copy in `Content/tars.ts`) that makes the fold's live header read the same sentence — re-attach it if a rebase rewrites `toolCallLine`.
- **pwc_tars-side changes**: `builtin_tool_runner.BUILTIN_TOOLS` lets `create_chart` / `generate_file` take the optional `knowledge_base_id` (+ spreadsheet) bindings, so they can `sql` against the bound database like in pwc_tars's chat; the `/tools/<name>/stream` route and `emit` / `abort_event` on `run_tool`; the table task's per-group progress.
- **Live progress**: every direct call (built-ins and `tars_plugin_*`) goes to `POST /api/langflow-service/tools/<name>/stream` (pwc_tars `tool_stream.stream_tool`: the tool runs on a worker thread with a fresh app context carrying the request's `flask.g`, its `Status` / `AgentProgress` events stream as `{type:'progress'}` SSE frames, then `{type:'result'}` or `{type:'error'}`, 15s keepalives, and a closed stream aborts the tool); `runTarsServiceTool` (`tars/tools/client.ts`, on `tarsStream` in `tars/client.ts`) falls back to the JSON route when the stream route 404s. Progress reaches the card the way web-search results do: `initialize.js` hands its `createAttachmentEmitter` to `loadToolsForExecution`, which wraps it in `createTarsProgressReporter` (`tars/tools/progress.ts`) as `options.tarsProgress`; the tool reports against `config.toolCall.id` as a live-only `tars_trace` attachment `{ trace: [], progress }` with the fixed `file_id` `tars-progress-<toolCallId>`, so the client upserts one line in place and nothing is persisted. `TarsToolCall` and the fold header (`getTarsToolProgress` in `Content/tars.ts`, threaded through `live.ts`) show it while the call runs. `run_table_task` reports 「已處理 k / N 列…」 as each row group finishes (pwc_tars `executor.map_one_row_group`).
- **Generated links survive summarization**: a chart / file link exists in the history only as tool output and reply text, both of which summarization may drop, so it is also listed outside the summarizable history. Every link rides the call's `tars_trace` artifact (`step.links` for built-ins, `links` for nested runs; `toTarsTraceArtifact` keeps a trace-less reply that generated something). At turn start `resolveTarsTurnFiles` reads them off the parent chain's attachments in the same thread read and walk as the spreadsheets (`TARS_THREAD_MESSAGE_FIELDS` projects only the attachments' link fields) and lists the newest `tars.generatedLinksLimit` (librechat.yaml, default 20, `0` = off; schema in data-provider `src/tars.ts`) as `generatedFilesContext`, which `addTarsGeneratedFilesContext` (`tars/files/generated.ts`) puts in the initialized agent's `dynamicToolContextMap['tars_generated_files']` — on the agent, not on the map `loadTools` returns, because a turn that loads no tools gets no map back. Within a turn `refreshTarsTurnGeneratedLinks` (`tars/files/live.ts`) appends each new link to the running `AgentContext.additionalInstructions` and sets its private `systemRunnableStale`, so the next model call rebuilds the system prompt. `attachTarsGeneratedLinks` wraps the `ON_TOOL_EXECUTE` handler `getDefaultHandlers` registers and runs `refreshTarsTurnGeneratedLinks` on each successful result before the batch settles; chat tools always run event-driven (`definitionsOnly: true`), which never emits `on_tool_end`. If an `@librechat/agents` bump drops that private field, the hook warns and does nothing, and `live.spec.ts` fails.
- **Generated links the model rewrote are repaired before saving**: asked to copy a link verbatim, models still rewrite it — OpenAI-family models especially prefix `sandbox:` (or write `sandbox:/mnt/data/<file>`), invent a host (`example.com`, `chat.openai.com`) or drop `?sig=`, and the link opens nothing (the relay answers an unsigned link 403). `sendCompletion` (`controllers/agents/client.js`) passes the completion through `repairTarsGeneratedLinks` (`tars/files/repair.ts`): every markdown link or image whose file name a validly signed relay link names — read off this turn's tool outputs and each reachable agent's `tars_generated_files` context by `signedTarsAssets` (`tars/assets.ts`) — is pointed back at that link, so the saved reply, the pwc_tars mirror and the `final` event all carry it. Only LibreChat mints those signatures, so the model cannot get a link to a file no tool returned; a file name two generated files share is left alone. Old messages are not rewritten on render: react-markdown's default `urlTransform` blanks a `sandbox:` href before the anchor sees it.
- Not yet: the database schema is read through `tars_sql_schema` (one extra model round) rather than pre-listed in the prompt as pwc_tars does.

`tars_agent` (`/api/langflow-service/agent`, `packages/api/src/tars/agent/`) and the individual loop tools (`sql_agent`, `rag_agent`, `chart_agent`, `data_query`, `table_task`) remain only for saved agents that list them explicitly and for Langflow; the chat no longer mounts them.

### Long attachments (`fileConfig.longFiles`)

A turn whose attachments carry more extracted text than the model can take is fitted, not refused. With `fileConfig.longFiles.enabled` (off in the schema default, which keeps upstream behavior; on in this repo's `librechat.yaml`, alongside `fileTokenLimit: 128000` so models up to ~256k context keep their full 50% single-file share without leaving an overly wide cap when a window is unknown), `assertAgentAttachmentLimits` stops refusing on `fileContextCharLimit` (the "exceeds the configured extracted document text limit" error, which counted every replayed file's full text, including files a provider receives as a PDF), while the count and byte limits stand. Instead the attachment text an agent cannot prune shares `longFiles.contextRatio` (default 0.5) of its context window in equal parts: a message's text-delivered files, its documents the vLLM fallback sends as text, and the agent's own File Context in its instructions (`files/windows.ts`: `resolveMessageFileWindow`, `scopedFileWindows`, both no-oping immediately when `longFiles` is off or `req` is absent). Every agent on the shared history reads a message (the primary agent and `agentConfigs`: added conversation, handoff, chain), so a message's part comes from the smallest of their windows; a subagent or a lazily resolved agent reads only its own File Context and keeps its whole window. Within a part the files split by water-filling, none past `fileTokenLimit` (`files/budget.ts`: `resolveFileTextBudget`, `allocateTokenBudget`, `fitTextsToBudget`; the fallback gives each document an equal share, `shareOfBudget` in `files/encode/fallback.ts`), and a cut file ends with a `[Truncated: ...]` line naming how much of it is included, with the kept and dropped character ranges logged. The windows are the initialized agents' `maxContextTokens`. `AgentClient.getFileTextWindow` sizes a message for `BaseClient.addFileContextToMessage` and `addDocuments`, counting parts from the attachments the message was loaded with (`noteFileWindowAttachments`; a stored message's `files` are refs without extracted text; mid-run steers in `agents/steering/media.ts` pass hydrated `files` on their throwaway message for the same split), and `scopedFileWindows` sets `contextTokens` on the `endpointsByAgentId` maps that `buildMessages` and `resumeCompletion` hand to `buildAgentScopedContext` (on resume `resumeSharedFiles` covers model-bound checkpoint files plus deduplicated model-bound request files, which can only shrink a part). Shared run-file encoding (`agents/files/encode.ts`, fed `maxContextTokens` from `buildAgentToolContext` in `api/server/services/Endpoints/agents/skillDeps.js`) splits through `resolveMessageFileWindow` as well, and both remote agent APIs (`agents/remote/prompt.ts` for `/api/agents/v1` and `api/server/controllers/agents/responses.js` for Responses) forward `contextTokens: runAgent.maxContextTokens` on `endpointsByAgentId`. Older messages get the same split and are then left to the run's own pruning; with no known window the per-file `fileTokenLimit` alone applies, as before, and `fileContextCharLimit` still refuses nothing (the text fallback still cuts each document to it). A cut is logged under the extraction logs' label, `file_id=` rather than the name while a file content policy is active. Not covered yet: a provider-delivered document (a PDF Gemini reads natively) is not estimated and takes no part, so a document larger than the model's window now reaches the provider and fails there instead of at admission; the rest of a cut file is unreachable until a paged reading tool exists; the instructions, tools and history must fit in what `contextRatio` leaves; local vLLM models still resolve their window from the 32k default rather than `max_model_len`.

### TARS spreadsheets on LibreChat files + langflow tools (chart / data / table-task)

Chat uploads use **LibreChat's native file store** (`/api/files`, the 附加檔案 panel / 我的檔案 library) — pwc_tars's 長期記憶區 (`memory_document`) is no longer used, so a file is reusable across every brain and session. pwc_tars's spreadsheet tools still do the querying: per turn, `primeTarsTurnFiles` (`packages/api/src/tars/files/turn.ts`, started next to init in `packages/api/src/agents/initialize.ts`, fail-soft, memoized per request) collects the csv/xlsx/xls of the message being answered **plus every earlier message up its parent chain** (never a sibling branch), hydrated owner-scoped; any spreadsheet auto-equips the data tools before `loadTools` and is listed as `toolContextMap['tars_data_files']`. pwc_tars cannot read LibreChat storage, so each tool call sends `data_file_refs` — JSON `[{id, filename, path}]` where `path` is `/api/tars/files/<file_id>?u=&exp=&sig=` (HMAC of `JWT_SECRET` over file + owner + expiry, 10 min, `tars/files/sign.ts`); pwc_tars prefixes its own sys_config `KEY_LIBRECHAT_BASE_URL` origin (never a caller-supplied host), downloads into a per-`file_id` cache that keeps the original file name (table names derive from it; pwc_tars `langflow_service/remote_files.py`, hourly TTL purge) and hands the paths to `DataWorkspace`. The route (`api/server/routes/tars/files.js` → `createTarsFileHandler`, mounted ahead of the JWT-guarded `/api/tars`) serves only spreadsheets, only to a valid signature, only the signed owner's file. librechat.yaml sets `fileConfig.defaultLLMDeliveryPath.overrides` for the spreadsheet MIME types to `none`, so the bytes are stored without the sheet also being extracted into the prompt; other attachments keep LibreChat's own delivery (text context, vision). Audio is forced to `text` and transcribed by native STT, which this fork lets route per chat endpoint: `speech.stt.provider` is the default (mic + other chats, `openai` / `gpt-4o-mini-transcribe`), `speech.stt.endpoints` maps an endpoint to a provider (`google: gemini` → `speech.stt.gemini`, a fork-added provider that sends the audio inline to `generateContent`, `files/transcribe.ts` `transcribeWithGemini`, pwc_tars's transcription prompt), resolved by data-provider `resolveSpeechProvider` (`isSpeechProviderConfigured` uses it too); with `speech.stt.gemini.segmentSeconds` (600 in this repo's yaml, unset = whole file) an MP4 / M4A goes as parallel segments of its AAC soundtrack with long digital silence left out (`files/aac.ts`, no ffmpeg; webm, mp3, wav and fragmented MP4 still go whole), since a two-hour video sent whole took about four minutes and sometimes came back empty, and an empty, 429 or 5xx reply is asked for once more; the turn's attachment size limit counts a transcribed recording by its transcript (`turnBytes` in `agents/attachments.ts`, `attachments.test.ts` fails if it is lost); provider `apiKey`s may be `${tars:KEY}` — `STTService.getProviderSchema` resolves it through `resolveTarsSchemaApiKey` (`tars/sysconfig.ts`), which throws rather than send an unresolved placeholder. `speech.stt.traditionalChinese: true` converts every transcript (attachments and the composer mic) to Traditional Chinese with Taiwan phrasing via `convertSpeechTranscript` (`files/audio.ts`, `opencc-js` cn→twp = pwc_tars's OpenCC s2twp).

Three tools call `/api/langflow-service/{chart,data,table-task}` through the shared client `packages/api/src/tars/langflow/client.ts` (service key = sys_config `KEY_LANGFLOW_API_KEY`, no env override — pwc_tars owns the value; model matching same as sql_agent, no pin; the gateway headers are always sent, as for sql_agent — `sql/client.ts` was refactored onto this client):
- **`Tools.chart_agent`** (「產生圖表」) — full sql_agent-style wiring: `AgentCapabilities.chart_agent` (must be listed in librechat.yaml capabilities), `PermissionTypes.CHART_AGENT`, `interface.chartAgent`, `TEphemeralAgent.chart_agent`, badge `ChartAgent.tsx` + pin + ToolsDropdown (gated on `startupConfig.tarsAuth`). pwc_tars renders a PNG under its unauthenticated `/static`, on whatever host its sys_config `HOST` names (a dev pwc_tars sharing the deployed DB gets the deployed host, where the file does not exist). So `runLangflowCapability` rewrites every `/static/{quickchart,generate_output}` link in `answer`/`chart_url`/`file_url` to LibreChat's relay `GET /api/tars/static/:dir/*splat?sig=` (`packages/api/src/tars/assets.ts`, mounted ahead of `/api/tars` in `api/server/index.js`), and the browser never reaches pwc_tars. The relay serves only those two dirs and a fixed file-type list under its own content type (never `/static/uploads`), and authorizes by an HMAC of `JWT_SECRET` over the path rather than the session: an `<img>` cannot send the JWT, and shared views keep working. Links in messages from before the relay still point at pwc_tars.
- **`Tools.data_query` / `Tools.table_task`** — **never user-toggled**: when the thread has spreadsheets, `initialize.ts` now equips the `tars_data_*` built-ins (see the TARS built-in tools section) before `loadTools` (ephemeral AND saved agents); the two individual tools remain for saved agents that list them, the spreadsheet list goes in as `toolContextMap['tars_data_files']`, and ToolService gates them on `isTarsConfigured()` only. Both send `data_file_refs` (defaulting to all attached; requested `file_ids` outside the thread are dropped). `table_task` additionally resolves `knowledge_base_ids` from the active 專用腦 ∩ the user's chat list (`listTarsScopedKnowledgeBases`, without the `has_sql_database` filter), refuses cleanly with no domain/no KBs, runs up to ~29min (`TARS_TABLE_TASK_TIMEOUT_MS` default 1_740_000 — watch reverse-proxy idle timeouts), and appends the xlsx download link.

- **Run trace** — every capability reply carries pwc_tars's `trace`: the same records its own chat persists under `extra_content.trace` (thinking, notes, each nested tool call with input/output, runtime notices, plan), produced pwc_tars-side by `capability_runner._run_agent` → `sse_adapter.collect_agent_trace` (the headless twin of `consume_agent_stream`). The four tools are `content_and_artifact` (`langflowToolResult` / `toTarsTraceArtifact` in `langflow/client.ts`): the model still reads only the answer, the trace rides as a `Tools.tars_trace` attachment (`TTarsTraceArtifact`, both tool-end callbacks in `callbacks.js`) and renders under the tool call as 「執行過程」 (`client/src/components/Chat/Messages/Content/TarsTrace.tsx`, routed by `isTarsCapabilityToolName` in `Part.tsx`; a port of pwc_tars's `AgentTracePanel`). An older pwc_tars simply sends no `trace`, so nothing is attached.

Key files: `packages/api/src/tars/{files,langflow}/`, registry entries in `packages/api/src/tools/registry/definitions.ts`, dispatch in `handleTools.js`, gates in `ToolService.js`. The only pwc_tars-side change is the `trace` field on `/api/langflow-service/*` replies (pwc_tars branch `feature/langflow_service_trace`); everything else needed none.

### TARS personal memory (Memory Assist, LibreChat → pwc_tars)

pwc_tars's Memory Assist (extraction, embeddings, Milvus, retention) stays in pwc_tars; LibreChat calls its `/api/memory` API as the acting user (`tarsFetch` `asUser`, so `TARS_JWT_SECRET` is required) and needs pwc_tars branch `feat/refactor_memory_assist_to_api`. Everything lives in `packages/api/src/tars/memory.ts`.

- **Recall**: `primeTarsMemoryContext` runs in parallel with `initializeAgent` (memoized per request, handoff agents share it) and `addTarsMemoryContext` puts `memory_context` in `dynamicToolContextMap['tars_user_memory']`. The recall waits at most `tars.memoryAssist.contextTimeoutMs` (default 6s), and any failure just leaves the turn without memory. `enforceTarsMemoryPolicy` then holds it to `filters.memories`, as native memory is held, and drops a refused memory rather than failing the turn. Only turns with `req.body.text` take part, so the LLM gateway, `/v1` and the Responses API never see a user's memory. Compaction skips it, and so do temporary chats, judged by `isTemporaryTurn` (the stored conversation and a forced retention as well as the client's flag) for both recall and update.
- **Update**: `createTarsChatMirror` calls `scheduleTarsMemoryUpdate` after `createTarsMessage`, on `TARS_MESSAGE_STATUS.success` only, reusing the history it already read. pwc_tars extracts in the background on its own LLM credentials, not through the gateway: `/api/memory/update` sends no gateway header, so the matched `model_profile` needs a working key in sys_config.
- **Manual upkeep**: `personalization.memoryAutoUpdate` (default on, `PATCH /api/tars/memory/preferences`, `MEMORIES` USE + OPT_OUT; the 記憶模式 `Dropdown` — 自動更新 / 僅手動更新 / 關閉 — in the panel and Settings → 對話 → 記憶 is one choice over this and `personalization.memories`, `Memories/Tars/useMode.ts`). Off, `scheduleTarsMemoryUpdate` never calls pwc_tars, so nothing is extracted, added or rewritten by the AI through LibreChat; recall keeps running and the user adds, edits and deletes. pwc_tars's own chat path does not read this preference.
- **Deleting conversations**: memory is stored under LibreChat's `conversationId`, not `tarsConversationId`, so `forgetTarsConversations` (`services/Tars/mirror.js` → `deleteTarsConversationMemories`, pwc_tars `POST /api/memory/memories/delete_by_conversation`, 200 ids a request) takes the ids each delete path reports, cascade included, in any memory mode. Only semantic records go; the profile is user-level, as the delete dialog says. Best-effort: a failure is logged and the conversation is gone anyway. pwc_tars's own delete routes do the same in process, taking the owner from the conversation row rather than their client-supplied `user_id`. Conversations expiring by TTL do not pass through it, and an extraction already running can still write after it.
- **What a reply could refer to**: pwc_tars's `/context` also returns the `records` it was built from. `getTarsMemoryAttachment` (one standalone statement ahead of `awaitMemoryWithTimeout` in `AgentClient`, so it lands on the response through `artifactPromises`) stores their ids and line count, no text, as a `Tools.tars_memory` attachment, and `Chat/Messages/Content/TarsMemoryRecall.tsx` resolves the ids against the user's current memory only when opened. Never store the text there: a memory the user later edits or deletes must not live on in old messages or shared links. `getTarsMemoryAudit` hands the same recall, text included, to `buildTarsMirrorTrace` as pwc_tars's `memory_context` row (`external_message_trace.py` accepts it), which the audit report shows as 使用者記憶; that copy is an audit record and stays after the user deletes the memory. It says 可參考, since the model is given these, not known to use them; `showTarsMemoryRecallAtom` (browser-local, off by default, Settings → 對話 → 記憶; never shown to a role without `MEMORIES.READ`) shows or hides the line without changing what the model receives. In manual upkeep the model is also told chat cannot save memory (`MANUAL_UPKEEP_NOTE`).
- **Gate** (`canUseTarsMemory`): `tars.memoryAssist.enabled` (librechat.yaml, default on), a linked account, `personalization.memories !== false`, role `MEMORIES.USE`. pwc_tars's `MEMORY_ASSIST_ENABLED` sys_config is its own kill switch on top.
- **UI**: `startupConfig.tarsMemoryEnabled` adds the sidebar's 個人記憶 entry (`useSideNavLinks`, `id: 'memories'`, so the existing shortcut works), rendering `SidePanel/Memories/Tars/` over `/api/tars/memory` (`api/server/routes/tars/memory.js`; `USE` plus `READ` to list, `CREATE` to add, `UPDATE` to edit, delete and clear, `OPT_OUT` for the upkeep preference; with `tars.memoryAssist.enabled` off every route answers 404). The panel re-reads the list every `tars.memoryAssist.panelRefreshMs` (default 30s, `0` off) while it is open and the tab visible, since background updates change it, and not while a row's dialog or the profile editor is open, because a refresh can replace a record's id and remount the row. Native `MemoryPanel` stays unmounted; the TARS panel keeps its shape (`PanelHeader` for title, + , search and a type `Dropdown` where it has a partition filter; `PanelFooter` for 記憶模式 and its status line; flat rows of the value over kind + date + reveal actions) with each profile line as its own row (`toTarsMemoryRows`), so editing or deleting a preference rewrites the record with `withEditedItem`. A row's speech-bubble action opens the source conversation after checking it exists (a memory can come from pwc_tars's own chat), the list's end offers 清除所有記憶 (`DELETE /api/tars/memory`), and `disabled` on the list reply (pwc_tars's `MEMORY_ASSIST_ENABLED` sys_config off) replaces the panel with an explanation. The panel's + (`Profile/Dialog.tsx`, `MEMORIES` CREATE) opens a list-based editor (`Profile/{Added,Held,Inline,draft}`) that snapshots the profile's id and items on open, warns and offers Reload (keeping unsaved new items, clearing the search query and resetting staged edits/removals on existing items) when it changes in the background, and dispatches through `planProfileSave`: add-only drafts append via `POST /api/tars/memory` (pwc_tars `POST /api/memory/memories`, creating the profile when absent), edits or removals of existing items (unlocked with `MEMORIES` UPDATE) rewrite the whole profile via `PUT /api/tars/memory/:id`, and removing every line deletes it via `DELETE /api/tars/memory/:id`. A semantic record belongs to one conversation and is pruned; a profile is recalled everywhere. On/off is the existing `personalization.memories` preference, set through 記憶模式 from both the panel and Settings → 對話 → 記憶 (`MemoryToggle`; the data controls tab it used to live on is hidden in TARS). An edit or a background profile rewrite replaces a record's id, so a 404 on save or delete means stale: the mutations refetch on settle and say so. Writes wait `tars.memoryAssist.writeTimeoutMs` (default 60s) for pwc_tars, which re-embeds the whole profile and finishes a write after the request is dropped, so a timeout answers 504 and the panel says the change may still land rather than that it failed. pwc_tars's edit limits live in `TARS_MEMORY_LIMITS` (data-provider) and must match its `record_format.py`, including its rule that a profile stored past them may be edited as long as it does not grow (`getTarsMemoryError`'s `heldItems`); pwc_tars trims what extraction writes to the same limits.
- **Do not also configure** librechat.yaml `memory:` or the `memory` agent capability: native memory writes to Mongo, which this panel does not show.

### TARS token usage (LibreChat → pwc_tars)

pwc_tars's `token_usage_log` is the one record of what model calls cost (personal quota, the token report), so every token LibreChat spends for a linked user reaches it. A mirrored turn carries its own: the chat model's `collectedUsage` plus the `tokens` its pwc_tars tools returned, which the mirror or report takes off the request (`takeTarsTurnToolUsage`). A tool that settles after that (a background call, a detached subagent's) records into nothing anyone reads, so `takeTarsToolUsage` (`tars/tools/usage.ts`) hands each later record to the turn, which reports it as its own `chat` usage. Everything no mirrored message carries goes to pwc_tars `POST /api/message/record_usage` as the user (`asUser`, so `TARS_JWT_SECRET` is required), from `tars/usageReport.ts`: `reportTarsCollectedUsage` (end of `AgentClient.recordCollectedUsage`), `reportTarsFallbackUsage` (end of `AgentClient.recordTokenUsage`: LibreChat's text-count estimate when the provider reported nothing, under upstream's own `hasRecordedPrimaryUsage` / `hasRecordedProviderUsage` test, so pwc_tars gets an estimate exactly when LibreChat bills one), `withTarsDetachedUsageReport` (around the detached subagent recorder) and `reportTarsApiUsage` (after `recordCollectedUsage` in the remote agent API, `/api/agents/v1/chat/completions` and the Responses API, with the `tokens` of the pwc_tars tools the run called). `ref_type`: `title`; `activity_label` (activity, phase and reasoning labels); `subagent` (detached subagent calls, which may outlive the turn); `compaction` (a manual compaction, never mirrored); `chat` for a turn no message carries — a remote agent API run, a temporary chat (`isTemporaryChat`, the test the mirror skips on) and each segment of a turn paused for human review (`pendingApproval` on the paused client, or `stagedApproval` during an Event Actor invocation, which publishes the pause after `chatCompletion`; `tarsResumedSegment` on each resumed one). The resume route mirrors that turn once it finishes (`toTarsResumedTurnMirror`, `usageReported: true`): the message holds no usage of its own, and pwc_tars adds the segment reports to it. pwc_tars accepts a report from before its message exists and adds it when the mirror creates the message. Reports and mirrors name the saved agent (`savedTarsAgentId`, `token_usage_log.agent_id`). `/api/langflow-service` calls send `X-TARS-Usage-Owner: caller`: LibreChat records the `tokens` a call returns, so pwc_tars logs only what the call spent beyond them (`langflow_tool`); a caller without the header (Langflow, pwc_tars's own chat) is logged in full.

Not reported: native memory (`memoryAgent`; TARS runs pwc_tars's), STT transcription and `GeminiImageGen`. The LLM gateway (`/v1m`) is pwc_tars's own call, metered pwc_tars-side, so `reportTarsApiUsage` stays off its path (`createAgentChatCompletion`).

**Outbox**: every mirror and usage report carries an idempotency key (`request_id`, a unique index pwc_tars-side). One that fails because pwc_tars did not answer, timed out, or answered 5xx or 429 is kept in Mongo `tars_outbox` (`deferTarsWrite` in `tars/outbox.ts`; the store is data-schemas `createTarsOutboxStore`) and resent by the cluster leader, as the system tenant, every `tars.outbox.intervalMs` (default 60s), `batchSize` (50) a round, backing off from 1 min to 1 h; at `maxAgeMs` (7 days) it is dropped with an error log. A round stops at the first write pwc_tars does not answer or answers with a 429. A kept mirror whose conversation was deleted meanwhile is dropped (`redeliverTarsMirror`), and the link save never upserts, so a deletion is never undone; the dropped turn's tokens still go to `record_usage`, under the mirror's own `request_id`. A TTL index clears what no instance drains a day after it expires. A 4xx is never kept, and `tars.outbox.enabled: false` only logs failures. A resent mirror schedules no memory update. Without `TARS_JWT_SECRET` every report fails before it is sent and waits in the outbox until the secret is set or the report expires.

pwc_tars side (branch `fix/llm_token_usage_meter`): `apps/services/token_quota.py` (`record_message_side_usage`, `claim_early_usage`, `REPORTED_REF_TYPES`), `apps/services/langflow_service/usage.py`, migration `sql/3_update_sql/before_20261123/token_usage_log_source_request_id.sql` (`source`, `request_id`, `agent_id`). Rows recorded from this side carry `source` `tars.ai` (`SOURCE_LIBRECHAT`; rows written before the rename say `librechat`). An older pwc_tars answers `record_usage` with a 404, which is logged and not kept, and ignores the new fields. The reverse does not hold: an older LibreChat sends no `X-TARS-Usage-Owner`, so this pwc_tars logs its tool tokens on the call and again on the mirrored message; ship LibreChat first or together. Key files: `packages/api/src/tars/{usageReport,outbox,chat}.ts`, `packages/data-schemas/src/tars/outbox.ts`, `api/server/services/Tars/{outbox,mirror}.js`.

### TARS audit trace panel (執行明細, LibreChat → pwc_tars → LibreChat)

The audit report's 執行明細 dialog (`client/src/components/Admin/Tars/Audit/Trace/`) shows two kinds of message. One LibreChat mirrored carries `source: 'librechat'` (`TARS_MIRROR_SOURCE`) on its `request` record and is shown in LibreChat's own terms (`summary.mirrored`); pwc_tars's own messages keep their own switches and sections.

- **Recorded with the turn** (`tars/trace.ts`, `tars/chat.ts`): the agent's and MCP servers' names, and the skills applied without a tool call (`applied_skills`, off the initialized agent's `manualSkillPrimes` / `alwaysApplySkillPrimes`). Older messages hold ids only.
- **Added when the trace is read** (`nameTarsMessageTrace`, `tars/audit.ts`): current names, which win over the recorded ones, and the saved agent's settings at the time, taken from its version history (`tars/snapshot.ts`) with the number 版本記錄 shows. The mirror records a digest of the settings that ran (`agent_fingerprint`), which finds the version even after a restore, since LibreChat versions have no id and a restore saves none; older messages go by time and get no number, since that is a guess. The instructions are never sent nor mentioned: they only go into that digest, and the version says where to read them. Each lookup is best effort: one that fails leaves ids or no settings, never a failed trace.
- **Tools** (`Trace/turn.ts`): a chat's come from its switches, a saved agent's from its tool list, each marked 已使用 or 未使用. Green means used, never merely on: pwc_tars's own switches (`Trace/switches.ts`) need a call or event of theirs in the trace, and the reasoning effort needs thinking, or `reasoning_tokens` from a provider that hides it. `TARS_AUDIT_RUNTIME_TOOLS` (data-provider) says which switch a runtime tool belongs to; `tars/runtime.spec.ts` fails when upstream mounts one it does not list.
- **Replay** (「重現這則訊息」, `Trace/plan.ts`, `client/src/components/Tars/Replay/`): opens a chat with the turn's agent or model, switches and question, unsent. Shown by default, for a saved agent's turn only to a LibreChat `ADMIN`, since nobody else may open an agent not shared with them; `tars.messageReplay.enabled: false` in librechat.yaml hides the button (`startupConfig.tarsMessageReplayEnabled`), makes both replay routes answer 404 and ignores the replay mark a request carries; a conversation already marked stays a replay. Marked experimental on the button only, by a flask icon (`Experimental.tsx`) whose tooltip says 實驗版. What the question was sent with comes from LibreChat's stored question (`picks` on `GET /api/tars/audit/messages/:messageId/replay`): its quotes, the skills picked for it and the reasoning level its branch last picked, put in the composer by `Replay/usePicks.ts` (the level only once the composer knows its agent or model, which would otherwise clear it). With that conversation deleted only the skills are left, from the trace, and the dialog says so. `Dialog.tsx` asks first what else to bring: the earlier messages, their tool results, the attachments and the audited user's recalled memory, all on by default (attachments and memory may hold that user's personal data, as the line under each says). Earlier messages are copied by the new tab before it opens (`POST /api/tars/audit/messages/replay`, `tars/replay/`; never mirrored). Tool calls come from LibreChat's own stored conversation, up the one branch, and only after pwc_tars let the reader read that message's trace; once the user deletes the conversation only the trace's text is left. Attachments (`tars/replay/files.ts`) are copied to the reader rather than shared, so no file ownership check needs an exception: only files that message's trace names (and, while the conversation still exists, its owner owns), the question's into the composer (`handedComposerFilesFamily`), an earlier message's back onto that message. `tars.replayFiles` sets `retentionDays` (default 7) and `maxTotalBytes` (default 100MB). The copies carry `FileContext.tars_replay`, which is in `UNHELD_CONTEXTS` (`fileHolds.ts`): under any other context, saving a message that names the file would lift its deadline. One that cannot be copied is named in the dialog or a toast, and the rest go ahead. Every turn carries `ephemeralAgent.tars_replay_of`, the audited message's id, and the conversation keeps it as `tarsReplayOf` (in `TARS_PRESERVED_CONVERSATION_FIELDS`). A marked turn is mirrored and metered as the reader's own, says which message it replays (`request_raw.replay_of`), never updates their personal memory and never recalls it: it is given `tars_replay_memory` when that came along (held by the tab, so a reload drops it), else no memory.
- **Provider** (`Trace/provider.ts`, `ModelPath.tsx`): a model is shown with its provider's icon and name, since OpenAI and Azure OpenAI serve the same names. The mirror records `provenance.provider` from the initialized agent's `endpoint`, not its `provider`, which Azure's initialization sets to `openAI`. Older turns use the chat's endpoint, or the saved agent's settings when those are known to have run; otherwise only the model is shown.
- **Stopped runs**: a call with no output in a turn the user stopped is 已取消, inferred on read, so older messages show it too. Generation speed counts thinking time, leaves out `reasoning_tokens` when the provider hid the thinking (no time covers them), and is left out when the last model call reported no tokens. Prompt speed is the final call's input tokens over the time from sending it to its first token: `noteTarsModelStart` (the `CHAT_MODEL_START` handler) and `noteTarsRequestTime` (`ModelEndHandler`) note when each call was sent, which the trace keeps as the turn's `started_at` and the usage row's `requested_at`. It is left out when that time is unknown (a first turn from before it was recorded) or when hidden thinking came before the first visible token.

### Enterprise file decryption (pwc_tars decrypts; LibreChat and Langflow ask it)

Files encrypted by the enterprise system (by default recognized by the `IGEF` signature) are decrypted before anything inspects, reads or stores them. pwc_tars owns the one configuration (`file_decryption_config`), the per-user tokens, the call to the enterprise API and the audit log (`file_decryption_log`); admins manage it at `/admin/file-decryption`, users set their own token in Settings when the token mode allows or requires it.

- **LibreChat side** (`packages/api/src/tars/decryption/`): `policy.ts` caches the non-secret rules (`GET /api/langflow-service/files/decryption-policy`, `tars.fileDecryption.policyCacheTtlMs`), so a plain file costs no request; a match posts the bytes to `POST /api/langflow-service/files/decrypt` (`client.ts`). `matchesDecryptionPolicy` (which runs data-provider's `matchesTarsDecryptPolicy`, shared with the client) must agree with `matches_trigger` in pwc_tars and `matches_policy` in langflow_tars. Hooks: `decryptTarsFileInPlaceIfNeeded` on multer's temp file (chat files, images, the three avatar uploads, conversation import, STT), the `decryptTarsSkillUpload` middleware, and `createTarsMCPFileDecryptor` (`librechat_mcp_output`), which `attachMCPFileOutputs` runs on every file an MCP tool returns — inline, a Workflow download or a fetched link — before its text is read or it is saved; one that cannot be decrypted is dropped and the model is told why. Not covered: an inline image an MCP tool returns (it takes the image route, not `mcp_files`), `input_file` parts sent to `/api/agents/v1` or the Responses API, and files stored before the feature was turned on. Configuration is read from `req.config?.config?.tars?.fileDecryption`; `req.config.tars` does not exist.
- **When pwc_tars cannot answer**: the last known policy applies; with none ever read, `IGEF` files are still detected and refused rather than stored as ciphertext. A 404 (older pwc_tars) or an unset `KEY_LANGFLOW_API_KEY` means off.
- **Errors**: `TarsFileDecryptionError` carries the status for the user; 401 / 403 from pwc_tars become 502, since the client reads a 401 as an expired session. 428 means the user must set a personal token, or, with `missing_fields: ['user']`, that a mode requiring personal credentials got an upload with no pwc_tars user (an account not linked to pwc_tars): pwc_tars falls back to the shared token only for background work and for reads of files already in the system (`SYSTEM_READ_CHANNELS`), never for an upload.
- **Images**: the browser cannot decode an encrypted image, so with `tarsAuth` on `useFileHandling` reads the first bytes of an image it could not decode and, when they match the rules (`GET /api/tars/file-decryption/policy`, the same `matchesTarsDecryptPolicy` the server runs, from data-provider; the `IGEF` default until it loads), uploads it with a 1x1 placeholder size, which the stored image's own replaces; any other undecodable image is refused as upstream does. An avatar that is cropped in the browser first cannot be encrypted.
- **Channels**: each hook names a `sourceChannel`; a new one needs an entry in pwc_tars's `CHANNEL_TO_SCOPE` and a label in `FileDecryption/LogsTab.tsx`.

### TARS Plugin Tools (`tars_tool_sdk` → LibreChat, native dynamic tools)

pwc_tars's plugin tools — Python `StandardTool` files dropped into `TARS_TOOL_PLUGINS_DIR` (`backend/tars_tool_sdk/README.md`) — surface in LibreChat as **native tools named `tars_plugin_<name>`** (`tarsPluginToolName` / `isTarsPluginToolName` / `tarsPluginNameFromToolName` in data-provider `src/tars.ts`), not as MCP servers. pwc_tars stays the source of truth for the whole lifecycle: discovery (`GET /api/domain_settings/plugin_tools`, admin `POST .../plugin_tools/reload`), the per-brain switches (`sys_domain.domain_functions` under `plugin:<name>` — `{kind:'plugin', name, enabled, default_value, display_name, description}`, the exact shape pwc_tars's own editor writes, so both UIs read each other's data), the input schema (`GET /api/langflow-service/tools`, `kind === 'plugin'`, the pydantic `input_schema` passed to `tool()` as JSON schema after `normalizeJsonSchema`), and execution (`POST /api/langflow-service/tools/<name>` with `inputs`, `context.model_name`, and `settings: {question, user_id, domain_id, plugin_tool_names}` mirroring what pwc_tars's chat hands a plugin as `ctx.settings`). Manifests are cached 5 min (`primeTarsPluginManifests`, dropped by an admin rescan) because that listing health-checks pwc_tars's model profiles; a refresh that fails keeps serving the last listing and is retried on the next call, and with no listing at all the plugin and built-in tools are simply not equipped (the model gets a tool error, the turn goes on).

Semantics mirror pwc_tars's chat exactly: the **brain's `domain_functions` is the gate** — `enabledTarsPluginFunctions(domain.domain_functions)` decides which plugins the chat offers and which start on, the user flips them per chat (`ephemeralAgent.tars_plugins: string[]`, hook `client/src/hooks/Tars/useTarsPluginTools.ts`, one Puzzle row per plugin in `ToolsDropdown` + composer badges `TarsPlugins.tsx`, pins in `PIN_TARS_PLUGINS_`), and the server re-checks in both ToolService paths via `resolveTarsPluginToolNames` (the port of pwc_tars `resolve_plugin_tool_names`: domain-enabled ∩ pwc_tars-loaded, fail-closed for unlinked users / no `domain_id` / pwc_tars errors). Definitions come from the primed cache through `getToolDefinition`'s fallback (`getTarsPluginDefinition`), instances from `handleTools.js` (`createTarsPluginTool`, `packages/api/src/tars/plugins/tool.ts`); a plugin that needs a model (`requires: ['llm']`) runs it on the chat model through the gateway like every other langflow-service call. **Admin surface** is the LibreChat 專用腦 editor (`Admin/Tars/Domains/Modal.tsx`, section 外掛工具 with 重新掃描 + 是否顯示 / 預設開啟 per plugin, invalid plugins listed but locked): the client sends `plugin_functions` and `packages/api/src/tars/domains.ts` merges it into the stored block server-side (`mergeTarsPluginFunctions`; on create pwc_tars defaults the block first, then a follow-up update merges), so the built-in feature keys pwc_tars manages are never rewritten from LibreChat. Env: `TARS_PLUGIN_TOOL_TIMEOUT_MS` (default 240s). **One pwc_tars-side change** rode along: `standard_tool_runner.run_standard_tool` now takes `ctx.question` from `settings.question` on the direct path, so plugins that read the user's message (`summarize_text` with `text` omitted) behave as in pwc_tars's own chat. The call also carries, as pwc_tars's chat does: `settings.data_file_refs` (the thread's spreadsheets as signed refs; pwc_tars downloads them and overwrites `settings.data_files` with the cached paths, so a caller using refs cannot also inject paths), `settings.file_input` (the thread's text-delivered attachments' extracted text, read only when the plugin runs), `history` (the branch above `parentMessageId`, last 20 `{role, content}` as `build_history_from_payload` shapes it — read from Mongo only when the plugin runs, `tars/plugins/context.ts`; an assistant turn carries its `ends_turn` plugin answers from the `tars_trace` attachments ahead of the model's line, since pwc_tars stores that answer as the message itself) and `direct_call: false` — without `data_files` a spreadsheet plugin cannot see the attachment, and pwc_tars's default `direct_call: true` would trust any server path the model names. Plugin links go through the `/api/tars/static` relay. A plugin whose manifest lists `replaces` (pwc_tars built-in tool names) takes those built-ins off the turn it is mounted on: `withoutReplacedTarsBuiltins` (`tars/tools/tool.ts`) runs on the two resolved sets in both ToolService paths, so only a plugin the brain actually allows replaces anything. pwc_tars's own registry reads the same attribute. Today that is `edit_excel` (「修改 Excel 檔案」, a first-party StandardTool in pwc_tars `apps/services/agent_core/tools/standard/edit_excel.py`): it changes cells of an attached .xlsx at the XML level and returns a copy with everything else untouched, shows the layout itself a sheet or a range at a time, and so replaces `workbook_layout`, which answers with every sheet at once. Its copies are served from `/static/generate_output/excel_edits/<user hash>/`, which the relay already covers. A plugin switch is not remembered across a page reload, so a follow-up after one runs without the plugin unless it is switched on again. A plugin that `ends_turn` has its `final_text` shown verbatim under the tool call (`step.answer` on the `tars_trace` artifact → `TarsPluginAnswer.tsx`, `<details>` rendered as real disclosures) and the model is told to add only a line: asked to relay it, the model dropped the rule trail and shifted table cells.

## Workspace Boundaries

- **All new backend code must be TypeScript** in `/packages/api`.
- **`/api` holds wiring, not behavior.** When a change would add logic to a CJS file under `/api` —
  a branch, a helper, a validation step, a new service call — that logic goes in `/packages/api`,
  and the JS file keeps only what wires it up: requires, route registration, request plumbing, and
  the call into the TS module. `api/server/services/MCPRequestContext.js` is the shape, at thirteen
  lines of re-export. "Minimum" describes how much behavior `/api` gains, not how small the diff is:
  lifting a function into `/packages/api` and calling it is the larger diff and the correct one.
  Editing an existing CJS file is the common case and the rule applies there, not only to new files.
- Database-specific shared logic goes in `/packages/data-schemas`.
- Frontend/backend shared API logic (endpoints, types, data-service) goes in `/packages/data-provider`.
- Build data-provider from project root: `npm run build:data-provider`.
- **Database contracts stay inside `/packages/data-schemas`.** A Mongoose type in an exported
  signature — `FilterQuery`, `Types.ObjectId`, `Document`, `HydratedDocument` — makes the storage
  engine part of that module's public API, and every consumer then depends on Mongo instead of on
  the data it needs. Take and return plain typed objects, and express the query behind a
  data-schemas method. The boundary already leaks across dozens of files in `/packages/api`, so the
  rule is to stop widening it rather than to rewrite what exists; `/client` carries none of it and
  must stay that way.
- **New levers ship configurable.** A limit, timeout, toggle or capability introduced in code earns
  a field on `configSchema` (`packages/data-provider/src/config.ts`) so an operator can set it in
  `librechat.yaml`, with a default that reproduces today's behavior. Hard-coded constants and
  env-only switches need a reason. The schema is also what keeps one definition of the value instead
  of a constant, a fallback and a doc line that drift apart.
- **A backend module takes its dependencies, it does not reach for them.** Code in `/packages/api`
  should receive its config, database methods and clients from the caller the way
  `createModels(mongoose)` receives the app's connection, rather than importing app singletons or
  reading global state. A module the caller constructs can be tested without a running app and moved
  to another workspace without a rewrite; one that calls `getInstance()` can do neither. This is the
  backend half of "Client State Ownership" — pass it in, do not reach for it. The static singletons
  under `packages/api/src/mcp` are the shape to stop extending, not a pattern to copy.
- **Integrations arrive through an interface the caller supplies.** A provider SDK, storage backend,
  vector store or OAuth server is injected, so a second implementation is a new argument instead of
  a new branch in shared code, and a test can exercise the real logic against a substitute at the
  boundary rather than mocking the module that holds it.

---

## Git Workflow

- **Never `git commit` or `git push` on your own.** Do not commit or push unless the user explicitly asks for that action in the current request. Staging changes for review is fine; creating a commit or pushing is not.
- Standing approval does not carry over — a previous "go ahead and commit" applies only to that one request, never to later changes.
- Leave finished work as **uncommitted changes in the working tree** and tell the user what changed, so they decide when and how to commit.
- **Never `git push` / `git push --force` / `git push --tags`** to any remote under any circumstances.
- Other local git operations (`add`, `stash`, `branch`, `checkout`, `reset`, local `merge`/`rebase`) are allowed when they serve the task.

### Rebasing onto upstream (`main`)

`main` mirrors upstream LibreChat; `release/26P4_dev` is this fork's trunk and is
**replayed on top of it, never merged** — the fork stays a readable stack of TARS
commits. The operation recurs every few weeks (see the `backup/26P4_dev-pre-rebase-*`
branches), so it is worth doing the same way every time:

```bash
git fetch origin --prune && git branch backup/26P4_dev-pre-rebase-$(date +%Y%m%d) && git rebase main
```

`rerere` is enabled in this clone with a large resolution cache, so most recurring
conflicts replay themselves; only genuinely new ones stop the rebase.

**Conflict policy: TARS wins on intent, upstream wins on mechanism.** Take upstream's
rewritten code and re-attach our TARS hook to it — never resolve by deleting upstream
logic to keep our older copy of the same function. The exception is our own product
surface: TARS features, our design/theming, and our frontend components are
authoritative, so where upstream restyles or re-lays-out a screen we own, keep ours.

The same handful of files conflict nearly every round. Most resolve by **keeping both
sides**; the MCP selection files are the exception, and are called out as such:

| File | What conflicts | Resolution |
|---|---|---|
| `packages/api/src/auth/index.ts`, `packages/api/src/agents/index.ts`, `packages/data-schemas/src/index.ts` | export barrels — upstream appends a line where we appended `./tars` / `./passthrough` | keep both exports |
| `packages/data-schemas/src/schema/convo.ts` + `types/convo.ts` | `tarsConversationId` lands next to upstream's new conversation fields | keep both blocks |
| `api/server/controllers/agents/request.js` | the `require('@librechat/api')` destructure | upstream's list **plus** our TARS names; drop the duplicate `saveConvo` |
| `api/server/controllers/auth/LogoutController.js` | import line | fold `notifyTarsLogout` into upstream's `@librechat/api` require |
| `client/src/components/Chat/Input/ChatForm.tsx` | import block + `useSubmitMessage()` destructure | upstream's imports, our `insertPrompt` and `Disclaimer` |
| `client/src/components/Chat/Input/MCPSelect.tsx` | upstream keeps rewriting `selectedServers` / `displayText`, where we layer `visibleServers` (the `tars_*` filter) and `handleCredentialsClick` | keep our `visibleServers`-derived `selectedServers`; take **upstream's** `displayText` — it already reads from `selectedServers`, so our filter still applies. Additive helpers like `handleCredentialsClick` keep both |
| `client/src/hooks/MCP/useMCPSelect.ts` | upstream's pruning refactors (`configuredServers` → `retainedServers` + `canPruneSelections` + `ownsChatSelection`) collide with our ephemeral-agent pruning | **take upstream wholesale.** Upstream has since absorbed our "prune `ephemeralAgent.mcp` too" behaviour with a better guard — delete our duplicate block rather than re-attaching it, and pass `ownsChatSelection: true` in the tests that assert pruning |
| `.github/workflows/static-checks.yml`, `package.json` | our fork deletes the `paths:` trigger and the i18n + depcheck steps | re-apply those deletions **onto upstream's new file**, never restore our whole old copy |

Upstream dependency bumps ride along with the rebase (this last round:
`@librechat/agents` 3.7.11 → 3.7.13 and `sanitize-html` 2.17.6 → 2.17.7 in both
`api` and `packages/api`, plus new root `overrides` pinning `postcss-selector-parser`
6 and 7). `node_modules` is stale until you sync it,
and `packages/api` will not typecheck before then — **`npm run smart-reinstall` is
part of the rebase, not an optional follow-up.**

Then verify in this order, because each step feeds the next:

```bash
npm run build:data-provider && npm run build:data-schemas && npm run build:api
```

A stale `data-provider/dist` makes `data-schemas` report phantom "property does not
exist" errors — build before believing any typecheck. Then the four `tsc --noEmit`
projects (see "Code Style Check"), then `node scripts/static-checks.mts --against main`,
then the TARS suites:

```bash
cd packages/api && npx jest src/tars src/auth/tars src/agents/passthrough
```

```bash
cd api && npx jest strategies/tarsStrategy
```

Finally, confirm the integration seams survived the auto-merges — textual success is
not semantic success. The load-bearing ones: `primeTarsTurnFiles` in
`packages/api/src/agents/initialize.ts` and `addTarsGeneratedFilesContext` right after
its `initializedAgent` literal (`tars/files/agent.spec.ts` fails if it is lost),
`reduceVertexToolSchemas` beside it (`agents/vertex.spec.ts`), `signVertexToolCalls` right after `formatAgentMessages` in `controllers/agents/responses.js` (`responses.unit.spec.js`; same standalone-line rule), the `getTarsVertexClientOptions` spread
right before `...clientOptions` in `initializeGoogle` and `assertTarsVertexModel` beside `assertTarsVertexServiceAccount` there (`endpoints/google/initialize.spec.ts`),
`withTarsVertexModels` on both Google model paths, `loadDefaultModels.js` and the Google branch of
`loadDefaultEndpointModels` (`endpoints/config/defaults.ts`): upstream #17692 moved the picker onto the
second one and the `(enterprise)` models vanished while the full-catalog tests stayed green, so
`api/server/services/Config/catalog.tarsVertex.spec.js` reads every path and fails if any one loses them
(a guard in `.github/guard-specs.json`, since it reaches `packages/api` only through the built package),
the TARS tool gates in
`api/server/services/ToolService.js` (with `withoutReplacedTarsBuiltins` as its own statement right after the `Promise.all` that resolves the plugin and built-in sets, in both `loadToolDefinitionsWrapper` and `loadAgentTools`; `services/__tests__/ToolService.spec.js` fails if either is lost), the tool construction in `handleTools.js`
(including `attachWorkflowFiles` after `loadMCPTools`, which hands the turn's attachments
to Langflow flows — `langflow/files.spec.ts` covers the wrapper, not the call site — and
`attachMCPFileOutputs` right after it with its `downloadWorkflowFile`, guarded by
`handleTools.workflowOutputFiles.test.js`),
the `mcp_files` branch ahead of the image branch in both `createToolEndCallback` and
`createResponsesToolEndCallback` (`agents/callbacks.js`; the image branch returns, so it must stay
first; `agents/__tests__/callbacks.mcpFiles.spec.js` fails if either is lost), and the
`isAttachmentResource` check (`keepsFile`) in `formatToolContent` (`mcp/parsers.ts`; without it,
custom endpoints such as vLLM drop `tars/attachment` files returned by Workflow tools;
`mcp/__tests__/parsers.test.ts` fails if it is lost),
`mirrorChatToTars` in `agents/request.js`,
`TARS_PRESERVED_CONVERSATION_FIELDS` spread into `preservedFields` in `AgentClient.getTurnConversationFields`
(`controllers/agents/client.js`; without it a turn save `$unset`s `tarsConversationId`, the next turn opens a
second pwc_tars conversation and a delete no longer reaches the audit report; `client.test.js` fails if it is lost),
`withTarsMcpConfig` in `api/server/services/Config/app.js` (and `withWorkflowMcpConfig` wrapped around it, which splits the YAML `workflow` entry into one `workflow_<project>` MCP server per Langflow project; `langflow/config.spec.ts`. Keep its `outputFileLinks`: without it Workflow files fall back to the 3.5MB inline cap; `Config/__tests__/workflowOutputFiles.spec.js` fails if it is lost. A personal project's entry also carries `x-tars-workflow-access: agent-share`, and Langflow serves someone else's personal project only on that header from the system key; who may actually reach it is decided by `canUseWorkflowMcpServer` (`langflow/access.ts`, reads wired in `api/server/services/workflowShareAccess.js`), called from `assertTarsDirectMcpAccess` at the same three seams as the OIDC check: the owner; someone the Workflow page shares the project with (pwc_tars `sys_workflow_permission`, any role, through an enabled group too, only while they have Workflow; read by `readWorkflowProjectRoles` in `tars/workflow/roles.ts`, cached 30s per user and dropped by the share save), who gets every flow and finds the project in the tool library (`filterUsableWorkflowMcpConfigs`, which `filterVisibleTarsMcpConfigs` runs; the registry keeps each server's full project id, since `workflow_<8 hex>` alone could name another project), marked there with its creator's name and their role (`markWorkflowSharedWithMe` around `redactAllServerSecrets` in `getMCPServersList`, a per-user `tarsWorkflowSharedWithMe` on the listing that `AgentPanelContext` carries to `WorkflowShareBadge` in `ToolCard`, `ToolRow` and `ItemDialogHeader`; `controllers/__tests__/mcp.servers.spec.js` fails if the call is lost); or someone who may view an agent the owner authored that binds the flow (direct, group or public share; whole-server binding = every flow; remote-agent shares do not count), checked per tool on every call, for whom the tool library still hides the project; `claimWorkflowConfigRefresh` compares owner-visible servers only, because Langflow's `/flows` never lists a project shared with the user; `langflow/access.spec.ts`), `reconcileLangflowAgents` at the top of `getMCPTools` (`controllers/mcp.js`; the Workflow agent sync, debounced per user and shared with the agent list, so the agent builder sees Langflow's current flows: `refreshStaleCatalogs` in `langflow/sync.ts` drops a project's cached catalogue whose tool names, titles or descriptions no longer match, read under the user's resolved config because a project server registered after boot is not in the registry's base configs, and `followWorkflowToolRenames` in `langflow/renames.ts` moves every agent's `tools` and `tool_options` keys onto a renamed flow's new tool name, remembering each project server's flow id → tool name in the `keyvMongo` namespace `workflow_tool_names`; `routes/__tests__/mcp.spec.js` fails if the call is lost), `tarsWorkflowShared` in data-provider's `BaseOptionsSchema` (`mcp.ts`) and in the `redactServerSecrets` whitelist (`packages/api/src/mcp/utils.ts`; `mcp/__tests__/utils.test.ts` fails if it is dropped there): `withWorkflowMcpConfig` sets it on the system account's project servers, whose titles stay the bare project name, and the agent builder (`ToolCard`, `ToolRow`, `ItemDialogHeader` through `isSharedWorkflow` and `SharedWorkflowIcon`) marks them with an icon; the mirrored agents keep the `共用流程 - ` text prefix (`workflowProjectName`), since an agent name has no room for an icon, `stampTarsStepTiming`
in the `ON_RUN_STEP_CLOSED` handler of `agents/callbacks.js` and in the
`on_run_step_closed` replay of `RedisJobStore.ts` (one standalone line after
upstream's tool-call branch in each; keep it as its own statement when resolving,
never fold it back into upstream's `if`. `agents/__tests__/tarsStepTiming.spec.js`
and `stream/__tests__/RedisJobStore.tarsStepTiming.spec.ts` fail if either is
lost), `withTarsVertexUsageModel` right before the return of `contextualizeModelUsage`
(`agents/callbacks.js`; same standalone-line rule — the chat handler, `/v1/chat/completions` and
the Responses API all tag usage through it, and without it Vertex usage is billed under the bare
model id; guarded by the same `tarsStepTiming.spec.js`), `noteTarsFinishReason` after `collectedUsage.push` in `ModelEndHandler`
(`agents/callbacks.js`; same standalone-line rule, guarded by the same
`tarsStepTiming.spec.js`), `noteTarsRequestTime` right after it and the `CHAT_MODEL_START` handler calling `noteTarsModelStart` in `getDefaultHandlers` (same file, same rule, same spec; without either the audit trace has no prompt speed for first turns), `noteTarsMcpToolError` after `formatToolContent` in
`MCPManager.callTool` and `noteTarsMcpToolCall` right after `mcpManager.callTool` in
`services/MCP.js` (an MCP `isError` reaches the audit trace only through these two;
`mcp/__tests__/MCPManager.tarsToolError.spec.ts` and
`services/__tests__/MCP.tarsToolError.spec.js` fail if either is lost),
`toolCallRequestOptions` as the options of both `tools/call` requests in `MCPManager` (`callTool`
and the MCP App proxy; upstream rewrites those option literals, and without its `onprogress` the SDK
sends no progress token, so a Workflow tool is cut off at `timeout` again even though Langflow
reports progress; `mcp/__tests__/MCPManager.progress.spec.ts` fails if either loses it), with
`maxTotalTimeout` carried on `MCPConnection` (the same spec) and listed in `BaseOptionsSchema`,
`omitServerManagedFields` (`data-provider/specs/mcp.spec.ts`) and `ADMIN_CONFIGURABLE_FIELDS`
(`registry/__tests__/MCPServersRegistry.test.ts`),
`filterVisibleTarsMcpConfigs` around `resolveAllMcpConfigs` in `getMCPTools` / `getMCPServersList` (`controllers/mcp.js`) and around `getMCPSetupData`'s config in the `/connection/status` route (`routes/mcp.js`; without them every user can pick every pwc_tars server in the agent builder),
`tarsAgentShare.guard` and `tarsAgentShare.enableOnShare` in the `PUT` chain of `routes/accessPermissions.js` and `refuseNewBindings` plus `enableNewBindings` (after the agent write) in the revert handler of `controllers/agents/v1.js`; upstream moved the update handler into `packages/api/src/agents/updates.ts`, so there the refusal is `deps.refuseTarsBindings` right after `applyMCPToolAccess` (`updates.spec.ts`) and the audit record plus `enableNewBindings` sit in `saveAgentAndAudit` (`v1.js`), the `updateAgent` dependency it calls,
`isPersistableTarsTool` in `authorizeAgentTools` (`agents/authorizeTools.ts`; without it a save strips every `tars_*` tool), `existingTarsConversationId`, `tarsUsage` and `tarsAgent` in `createChatFinalization`'s `failure.read` (`agents/request.js`; a failed turn is mirrored from there),
`tars_knowledge_bases` in the get and revert handlers of `controllers/agents/v1.js` (`v1.spec.js`) and, with its explicit `null`, in `updateAgent` (`updates.spec.ts`), and `withTarsSummaryTools` on the get handler's basic VIEW summary (upstream #18801 cut its `tools` to the upload tools; without the agent's `tars_*` built-ins the chat reads 知識庫檢索 as off and drops the knowledge bases' prompts and the composer's knowledge-base picker; `v1.spec.js` fails if it is lost),
`resolveTarsAdminMenuKeys` in `getUserController` (`controllers/UserController.js`) and `withTarsAdminMenuKeys(getUserById)` in `refreshLocalSession` (`controllers/AuthController.js`) — no spec guards these two; without them a knowledge-base manager with no role grant loses 知識庫清單 from the menu while the API still lets them in,
`primeTarsMemoryContext` beside `primeTarsTurnFiles` and `addTarsMemoryContext` right after `addTarsGeneratedFilesContext` in `initializeAgent`, with `enforceTarsMemoryPolicy` after `prepareQueuedCodeFileContext` (`tars/files/agent.spec.ts` fails if any is lost), `scheduleTarsMemoryUpdate` after `createTarsMessage` in `tars/chat.ts` (`tars/chat.spec.ts`), `forgetTarsConversations` on all three delete paths of `routes/convos.js` (one standalone line each; `routes/__tests__/convos.spec.js`), `getTarsMemoryAttachment` ahead of `awaitMemoryWithTimeout` in `controllers/agents/client.js` and `TarsMemoryRecall` beside `MemoryArtifacts` in `ContentParts.tsx`,
`repairTarsGeneratedLinks` around `filterMalformedContentParts` in `sendCompletion` (`controllers/agents/client.js`; `agents/__tests__/client.tarsLinkRepair.spec.js` fails if it is lost),
`reportTarsCollectedUsage` at the end of `AgentClient.recordCollectedUsage`, `reportTarsFallbackUsage` right after `recordFallbackTokenUsage` in `AgentClient.recordTokenUsage` and `withTarsDetachedUsageReport` around the recorder `buildDetachedSubagentUsageRecorder` returns (`controllers/agents/client.js`; `agents/recordCollectedUsage.spec.js` fails if any is lost; without them titles, labels, detached subagents and paused turns never reach pwc_tars's token log), `reportTarsApiUsage` right after the `recordCollectedUsage` call in `controllers/agents/openai.js` and after both in `controllers/agents/responses.js` (one standalone `require('@librechat/api').reportTarsApiUsage?.(...)` statement each, never folded into upstream's `execution.track`; `__tests__/openai.spec.js` and both paths of `__tests__/responses.unit.spec.js` fail if one is lost; without them remote agent API runs and their pwc_tars tool tokens reach no log at all, since every tool call sends `X-TARS-Usage-Owner: caller`), `client.tarsResumedSegment = true` beside `client.responseMessageId` in `ResumeAgentController` and `mirrorResumedTurnToTars` after the title in `finalizeResumedTurn` (`controllers/agents/resume.js`; `agents/__tests__/resume.spec.js` fails if either is lost), `startTarsOutbox(appConfig)` in `startServer` (`api/server/index.js`; no spec guards it: without it a failed mirror or usage report is only logged),
the `resolveFileTextBudget` branch ahead of the per-file loop in `extractFileContext` (`files/context.ts`), the `isLongFilesEnabled` guard on the `extracted_text` limit in `assertAgentAttachmentLimits` and `contextTokens` in `buildAgentScopedContext`'s `extractFileContext` call (`agents/attachments.ts`), `contextTokens: this.getFileTextWindow(message)` in `BaseClient.addFileContextToMessage` and `addDocuments`, `noteFileWindowAttachments` right before `replayMessageAttachments` in `BaseClient.addPreviousAttachments` and right before `startAgentScopedContext()` in `AgentClient.buildMessages`, the `getFileTextWindow` override in `controllers/agents/client.js`, `scopedFileWindows` around the `endpointsByAgentId` that `buildMessages` and `resumeCompletion` hand to `buildAgentScopedContext`, `contextTokens: agent.maxContextTokens` on the four `endpointsByAgentId` maps `client.js` builds (two of them the late maps for lazily resolved agents), `resolveMessageFileWindow` in `agents/files/encode.ts` with `maxContextTokens: config.maxContextTokens` in `services/Endpoints/agents/skillDeps.js`, `contextTokens: runAgent.maxContextTokens` on `endpointsByAgentId` in `agents/remote/prompt.ts` and `controllers/agents/responses.js`, and `files: fileDocs` on `pseudo` in `agents/steering/media.ts` (`files/budget.spec.ts` and `files/windows.spec.ts` guard the first two and the split itself; the `fileConfig.longFiles` tests and the resume window and lazy resume tests in `controllers/agents/client.test.js` guard both `BaseClient` calls, the override, the `buildMessages` note, both `scopedFileWindows` calls and all four maps; `app/clients/specs/BaseClient.test.js` guards the `addPreviousAttachments` note; `agents/files/encode.spec.ts`, `services/Endpoints/agents/skillDeps.spec.js`, `agents/remote/prompt.spec.ts`, `controllers/agents/__tests__/responses.unit.spec.js` and `agents/steering/__tests__/media.spec.ts` guard the remaining paths),
the `usesDocumentTextFallback` return ahead of `filterProviderDocumentFiles` in `encodeAndFormatDocuments` (`files/encode/document.ts`; `files/encode/fallback.spec.ts` fails if it is lost), which sends documents to a `fileConfig` `supportsFileParts: false` endpoint (vLLM) as extracted text: its loop in `files/encode/fallback.ts` repeats the native loop's handling of a failed storage read, so port upstream changes to that handling there too: upstream `main` already skips a missing file through `skipMissingAttachment(..., onMissingFile)`, where the fallback still rethrows,
`verifyIdToken` before `mcpTokens` in `completeOAuthFlow` and `checkRefreshedIdToken` on the stored-client and pre-configured refresh paths of `mcp/oauth/handler.ts` (`mcp/oauth/idToken.spec.ts` fails if lost), `assertTarsDirectMcpAccess` in `MCPManager.callTool`, `discoverServerTools` and `getUserConnectionForTarget` plus `canUseServer` in `resolveMCPOAuthTarget` (the only enforcement for OIDC MCP entries; `mcp/__tests__/MCPManager.tarsDirectAccess.spec.ts` guards the first three), `dropDisabledTarsDirectTools` right before `selectRelevantTools` in `initializeAgent`, `resolveTarsDirectToolFilter` in `getMCPTools` (`controllers/mcp.js`), `tarsOidcTeardown` in the server `PUT`, `DELETE` and batch-delete routes of `routes/tars/mcp.js` (`routes/tars/mcp.spec.js` fails if lost),
the OIDC OpenAPI / custom API path, which adds no line to an upstream file but relies on upstream's `MCPConnection` sending an entry's static headers together with the OAuth bearer and treating the gateway's 401 as `oauthRequired` (`tars/mcp/gateway.oidc.spec.ts` runs the real client against `handleTarsMcpRequest` and fails if either changes; it binds a local port, as `oidc.spec.ts` does),
`attachTarsGeneratedLinks` right after the `ON_TOOL_EXECUTE` registration in
`getDefaultHandlers` (`agents/callbacks.js`; same standalone-line rule, guarded by the
same `tarsStepTiming.spec.js`), and on the frontend `TarsPromptsButton` and the
`useTarsPromptCommands` source in `PromptsCommand.tsx` (the `/` picker lists pwc_tars
prompts, matched by their `command` or name; `PromptsCommand.spec.tsx` routes it to its fixture).
`decryptTarsFileInPlaceIfNeeded` ahead of the first read of `req.file` in `routes/files/{files,images,avatar}.js`, `routes/convos.js`, `controllers/agents/v1.js` and `STTService.js`, and `decryptTarsSkillUpload` on both upload routes of `routes/skills.js` (`routes/files/decryption.spec.js` fails if any is lost; without one, ciphertext is stored with no error), `decrypt: createTarsMCPFileDecryptor(...)` in the `attachMCPFileOutputs` options of `handleTools.js` (`handleTools.workflowOutputFiles.test.js`), the `tarsAuth` branch of `img.onerror` in `useFileHandling.ts` (`isTarsEncryptedImage`; `useFileHandling.test.ts`),
`ReplayNotice` in the `queue` slot of `ChatForm.tsx` (without it a replayed turn opens with none of its
switches, attachments or picks; `ChatForm.barRenders.spec.tsx` fails if it is lost) and
`tarsMessageReplayEnabled` in `routes/config.js` (without it the replay button never shows;
`routes/__tests__/config.spec.js`).
Also on the frontend, the column header of a side-by-side comparison: upstream moved it into
`@librechat/chat` (`ColumnHeader`), so the host passes it in. `Content/SiblingHeader.tsx` wraps
`ColumnHeader` and hands it a `label` (`getEndpointLabelHeader` from `Content/tars.ts`, fed the
endpoint's `modelDisplayLabel` by `useGetEndpointsQuery`), and `ContentParts.tsx` mounts it
through the `renderColumnHeader` slot: a custom endpoint's label (`vLLM`) names every model it
serves, so without it two of its models compared side by side read the same; with it each reads
its model with the label noted beside it. `Content/__tests__/SiblingHeader.test.tsx` and
`packages/chat` `ColumnHeader.spec.tsx` fail if it is lost. `TarsMemoryRecall` likewise rides
the `renderMemoryRecall` slot of the package's `ContentParts`, `startsOpen` in `parts/Attachment.tsx` opens a group of up to
five files an MCP tool returned, as cards only (`parts/__tests__/Attachment.spec.tsx` fails if it is lost), and the live fold's TARS line the
`describeToolCall` hook on `ToolCallChrome` (`createTarsToolCallDescriber` in `Content/tars.ts`).
The chat model picker shows the display names admins give models in 模型管理
(`model_profile.display_name`, returned as `labels` by `GET /api/tars/models`). That picker
appears only on 通用腦 with no agent (`useModelSelectorVisible`, `Endpoints/__tests__/visibility.test.ts`),
and by design no other chat or picker surface reads the labels: pinned models, the agent builder
and the knowledge-base model pickers keep the model name (`fetchTarsModelOptions` maps
`model_name`; `fetchTarsKnowledgeBaseModelBindings` relabels each LLM option by its id, since
pwc_tars `get_models_by_knowledge` labels it with the display name). 模型管理 lists the display name under the name for admins.
`pickModelNames` sets `endpoint.modelNames` inside the TARS whitelist filter of
`ModelSelectorContext.tsx`, which also reads it in `getModelDisplayName` for the live announcer
(no spec guards these two), and it is read by one standalone branch
each in `EndpointModelItem.tsx` (row label), `SearchResults.tsx` (search) and
`Endpoints/utils.ts` (`filterItems`, `filterModels`, `getDisplayValue`), plus the `modelNames`
field on `Endpoint` in `common/selector.ts`. Keep those branches when resolving; the selection
itself must keep sending the model name. `Endpoints/__tests__/labels.test.tsx` fails if any
read is lost.
A new chat leaves a provider with no model to offer for the first one that has a model, which is
what lets an install with only an Azure key (a custom endpoint, listed after OpenAI) send its first message.
`getDefaultEndpoint` passes over providers without a key (`isTarsProviderKeyMissing`, in
`getEndpointFromLocalStorage` and `getDefinedEndpoint`; `utils/__tests__/getDefaultEndpoint.test.ts`),
and `useEndpointFallback` (`Endpoints/fallback.ts`), one standalone call in
`ModelSelectorContext.tsx`, moves a new chat off an endpoint whose models are all disallowed or
missing, and off a provider without a key that the chat was started on by name: `ChatRoute` passes the
last used setup as a preset, which `getDefaultEndpoint` honors as given
(`Endpoints/__tests__/fallback.spec.tsx` fails if the call is lost).

---

## Code Style

### Naming and File Organization

- **Single-word file names** whenever possible (e.g., `permissions.ts`, `capabilities.ts`, `service.ts`).
- When multiple words are needed, prefer grouping related modules under a **single-word directory** rather than using multi-word file names (e.g., `admin/capabilities.ts` not `adminCapabilities.ts`).
- The directory already provides context — `app/service.ts` not `app/appConfigService.ts`.

### Structure and Clarity

- **Never-nesting**: early returns, flat code, minimal indentation. Break complex operations into well-named helpers.
- **Functional first**: pure functions, immutable data, `map`/`filter`/`reduce` over imperative loops. Only reach for OOP when it clearly improves domain modeling or state encapsulation.
- **No dynamic imports** unless absolutely necessary.

### DRY

- Extract repeated logic into utility functions.
- Reusable hooks / higher-order components for UI patterns.
- Parameterized helpers instead of near-duplicate functions.
- Constants for repeated values; configuration objects over duplicated init code.
- Shared validators, centralized error handling, single source of truth for business rules.
- Shared typing system with interfaces/types extending common base definitions.
- Abstraction layers for external API interactions.

### Iteration and Performance

- **Minimize looping** — especially over shared data structures like message arrays, which are iterated frequently throughout the codebase. Every additional pass adds up at scale.
- Consolidate sequential O(n) operations into a single pass whenever possible; never loop over the same collection twice if the work can be combined.
- Choose data structures that reduce the need to iterate (e.g., `Map`/`Set` for lookups instead of `Array.find`/`Array.includes`).
- Avoid unnecessary object creation; consider space-time tradeoffs.
- Prevent memory leaks: careful with closures, dispose resources/event listeners, no circular references.

### Backend Database Performance

- On request startup and first page load paths, watch for serial database reads.
  Multiple round trips to MongoDB can add significant latency when the database
  is far from the app server.
- Prefer passing already-loaded request/user/config data through helper
  functions instead of re-reading the same user, role, tenant, or principal data.
- When two reads are independent, start them in parallel and gate the response
  on the authorization or validation result before returning data.
- Keep authorization, permission, and tenant checks semantically identical when
  parallelizing reads. Speculative reads must remain scoped to the authenticated
  user or tenant and must not write to the response before validation succeeds.

### Type Safety

- **Never use `any`**. Explicit types for all parameters, return values, and variables.
- **Limit `unknown`** — avoid `unknown`, `Record<string, unknown>`, and `as unknown as T` assertions. A `Record<string, unknown>` almost always signals a missing explicit type definition.
- **Don't duplicate types** — before defining a new type, check whether it already exists in the project (especially `packages/data-provider`). Reuse and extend existing types rather than creating redundant definitions.
- Use union types, generics, and interfaces appropriately.
- All TypeScript and ESLint warnings/errors must be addressed — do not leave unresolved diagnostics.

### Comments and Documentation

- Write self-documenting code; no inline comments narrating what code does.
- JSDoc only for complex/non-obvious logic or intellisense on public APIs.
- Single-line JSDoc for brief docs, multi-line for complex cases.
- Avoid standalone `//` comments unless absolutely necessary.

### Import Order

Imports are organized into three sections:

1. **Package imports** — sorted shortest to longest line length (`react` always first).
2. **`import type` imports** — sorted longest to shortest (package types first, then local types; length resets between sub-groups).
3. **Local/project imports** — sorted longest to shortest.

Multi-line imports count total character length across all lines. Consolidate value imports from the same module. Always use standalone `import type { ... }` — never inline `type` inside value imports.

### JS/TS Loop Preferences

- **Limit looping as much as possible.** Prefer single-pass transformations and avoid re-iterating the same data.
- `for (let i = 0; ...)` for performance-critical or index-dependent operations.
- `for...of` for simple array iteration.
- `for...in` only for object property enumeration.

---

## Frontend Rules (`client/src/**/*`)

### Localization

- All user-facing text must use `useLocalize()`.
- Every new or changed key must be written to **both** `client/src/locales/en/translation.json` and `client/src/locales/zh-Hant/translation.json` in the same change. Traditional Chinese is the product's primary display language and is maintained by hand here; leaving it out ships an English string to users. All other languages are automated externally — do not edit them.
- Match the Traditional Chinese wording pwc_tars already uses (專用腦, 使用者群組, 供應商, 額度, 配額, 專案 …) rather than translating the English literally; check the existing `com_ui_tars_*` entries in `zh-Hant` for the established term before inventing one.
- Insert keys in their sorted position and never reorder or reformat the surrounding entries — the locale files are not fully sorted, so rewriting them produces a diff that buries the real change.
- Semantic key prefixes: `com_ui_`, `com_assistants_`, etc.
- To find gaps: compare the two files' key sets (e.g. every `com_ui_tars_*` key present in `en` must exist in `zh-Hant`).

### Components

- TypeScript for all React components with proper type imports.
- Semantic HTML with ARIA labels (`role`, `aria-label`) for accessibility.
- Group related components in feature directories (e.g., `SidePanel/Memories/`).
- Use index files for clean exports.

### Theming and styling

- **Compose before styling.** Search `@librechat/client` for an existing primitive, semantic
  variant, or composition before adding feature-local classes or CSS.
- **Use semantic roles.** Colors and shared appearance values must come from the semantic
  Tailwind/theme roles. Do not add raw palette utilities, hard-coded hex/RGB/HSL colors, or
  light/dark-specific values in feature components.
- **Deepen the system when the need is reusable.** Add a focused variant to a shared primitive or
  extend the canonical, versioned theme-token registry when multiple screens should share the
  same design decision. Do not create shallow local wrappers that merely relocate class strings.
- **Themes are data, not arbitrary CSS.** Theme definitions may select semantic colors and shared
  appearance roles. They must not contain selectors, arbitrary CSS, application behavior, or
  alternate feature layouts. Preserve existing environment and stored-theme compatibility when
  changing the theme engine.
- **Keep layout and behavior local.** Feature structure, responsive layout, state-driven
  transitions, and specialized visualization may remain feature-owned. Expose a theme role only
  when it represents a stable, reusable appearance decision; do not turn every measurement into a
  global token.
- **Treat custom CSS as an exception.** Use it only when shared primitives and semantic utilities
  cannot express the requirement. Keep it narrowly scoped, consume theme variables where
  applicable, support light/dark and reduced motion, and add a brief code or PR explanation of why
  the exception is necessary.
- **Preserve defaults and prove variability.** New theme-aware variants must reproduce the current
  default appearance unless a redesign is explicitly requested. Test semantic-token use and, when
  extending theme capabilities, include a deliberately different reference theme to prove that
  components adapt without feature-specific overrides.

### Data Management

- Feature hooks: `client/src/data-provider/[Feature]/queries.ts` → `[Feature]/index.ts` → `client/src/data-provider/index.ts`.
- React Query (`@tanstack/react-query`) for all API interactions; proper query invalidation on mutations.
- QueryKeys and MutationKeys in `packages/data-provider/src/keys.ts`.

### Client State Ownership

The client is migrating from Recoil to Jotai. **New state is always Jotai**, including inside a file
that already imports Recoil. For existing state, the unit of conversion is one atom together with
every file that reads or writes it: the two libraries hold different atom objects, so an atom cannot
be half converted, and many files already import both — mixed imports are not a signal that either
choice is fine here. Convert the areas you touch rather than migrating wholesale, and split the work
by who owns the state:

- **Feature-owned state** — atoms a single feature both writes and reads. Convert these to
  Jotai as you touch them, with all of their consumers, and keep them inside the feature.
  `client/src/store/jotai-utils.ts` carries the equivalents for persisted atoms
  (`createStorageAtom`, `createStorageAtomWithEffect`, `createTabIsolatedAtom`), so a Recoil atom
  with a localStorage effect has a direct port.
- **App-global state** — preferences and shell state a feature merely consumes
  (`maximizeChatSpace`, `showScrollButton`, `enterToSend`, artifact visibility). A feature
  that could plausibly be extracted must not reach into `~/store` for these; accept them
  through props or a small context the host supplies. When a consumer sits outside the feature you
  are changing, leave the atom on Recoil and pass it in — do not convert the shell to make one
  feature tidy.

Passing app-global state in — rather than reaching for it — is what lets a feature move to
its own workspace later without a rewrite, and it keeps the Jotai conversion scoped to the
state a feature actually owns instead of dragging the global migration forward early.

### Data-Provider Integration

- Endpoints: `packages/data-provider/src/api-endpoints.ts`
- Data service: `packages/data-provider/src/data-service.ts`
- Types: `packages/data-provider/src/types/queries.ts`
- Use `encodeURIComponent` for dynamic URL parameters.

### Performance

- Prioritize memory and speed efficiency at scale.
- Cursor pagination for large datasets.
- Proper dependency arrays to avoid unnecessary re-renders.
- Leverage React Query caching and background refetching.

---

## Backend Rules (`api/**`, `packages/api/**`)

### Auth cache invalidation

When adding or changing code that mutates user documents, invalidate the auth user document cache
for the affected users. This covers single-user updates as well as bulk role and user mutations.
Without it, OpenID JWT request burst caching can serve a stale `req.user` until its TTL expires.

---

## Development Commands

| Command | Purpose |
|---|---|
| `npm run smart-reinstall` | Install deps (if lockfile changed) + build via Turborepo |
| `npm run reinstall` | Clean install — wipe `node_modules` and reinstall from scratch |
| `npm run backend` | Start the backend server |
| `npm run backend:dev` | Start backend with file watching (development) |
| `npm run build` | Build all compiled code via Turborepo (parallel, cached) |
| `npm run frontend` | Build all compiled code sequentially (legacy fallback) |
| `npm run frontend:dev` | Start frontend dev server with HMR (port 3090, requires backend running) |
| `npm run build:data-provider` | Rebuild `packages/data-provider` after changes |
| `npm run static-checks` | Run the CI static-check job locally, scoped to the staged diff |

- Node.js: v24.16.0
- Database: MongoDB
- Backend runs on `http://localhost:3080/`; frontend dev server on `http://localhost:3090/`

### Rebuild / Restart After Changing Code

**The `packages/*` workspaces compile to `dist/` and are consumed by `/api` and `/client`. `nodemon` (`backend:dev`) only watches `/api` — it does NOT rebuild packages.** So a change only takes effect after the right rebuild:

| Changed area | What to run | Notes |
|---|---|---|
| `/api` (backend JS) | nothing if on `npm run backend:dev` (auto-restart); else Ctrl+C + `npm run backend` | |
| `/client` (React) | nothing if on `npm run frontend:dev` (HMR, port 3090); for 3080 prod build re-run `cd client && npm run build` | |
| `packages/data-provider` | `npm run build:data-provider`, then restart backend | shared types/endpoints |
| `packages/data-schemas` | `npm run build:data-schemas`, then restart backend | DB schema/types |
| `packages/api` | `npm run build:api`, then restart backend | TS backend logic |
| Multiple / unsure | `npm run frontend` (builds all packages + client), then `npm run backend` | full rebuild |

Recommended dev setup: two terminals — `npm run backend:dev` (terminal A) and `npm run frontend:dev` (terminal B). Manually run the matching `build:*` only when touching `packages/*`. After changes, also run the relevant Jest tests and `npx eslint <changed files>` (zero warnings required).

> **Working agreement:** whenever code is changed, clearly explain to the user how to rebuild/restart and launch it — which `build:*`/restart command applies to the area touched, plus any env vars or services needed to see the change.

---

## Testing

- Framework: **Jest**, run per-workspace.
- Run tests from their workspace directory: `cd api && npx jest <pattern>`, `cd packages/api && npx jest <pattern>`, etc.
- Frontend tests: `__tests__` directories alongside components; use `test/layout-test-utils` for rendering.
- Cover loading, success, and error states for UI/data flows.

### Typechecking

- **A green build is not a typecheck.** `packages/api`, `packages/client` and `packages/data-schemas`
  build with `tsdown` alone, which emits without checking types. Only `packages/data-provider` runs
  `tsc` as part of its build.
- Run `npx tsc --noEmit` in the workspace you changed before calling it done. `client` also exposes
  it as `npm run typecheck`.
- `packages/client/tsconfig.json` excludes `*.spec.ts(x)` and `*.test.ts(x)`, so test files there are
  never typechecked — a type error in a spec surfaces only when the test runs.
- `npm run static-checks` runs the Static Checks CI job locally against your staged files;
  `npm run static-checks -- --against origin/dev` reproduces what CI sees for a pull request, and
  `npm run static-checks:full` adds the slow gates (TypeScript, config migration tests, unused i18n
  keys, unused npm packages).
### Live LLM / chat testing

- When exercising real chat / LLM flows (manual or end-to-end, e.g. verifying the pwc_tars conversation mirror), **only use the `gpt-5.4-mini` model**. Do not send live requests with any other model.

### Live LLM / chat testing

- When exercising real chat / LLM flows (manual or end-to-end, e.g. verifying the pwc_tars conversation mirror), **only use the `gpt-5.4-mini` model**. Do not send live requests with any other model.

### Philosophy

- **Real logic over mocks.** Exercise actual code paths with real dependencies. Mocking is a last resort.
- **Spies over mocks.** Assert that real functions are called with expected arguments and frequency without replacing underlying logic.
- **MongoDB**: use `mongodb-memory-server` for a real in-memory MongoDB instance. Test actual queries and schema validation, not mocked DB calls.
- **MCP**: use real `@modelcontextprotocol/sdk` exports for servers, transports, and tool definitions. Mirror real scenarios, don't stub SDK internals.
- Only mock what you cannot control: external HTTP APIs, rate-limited services, non-deterministic system calls.
- Heavy mocking is a code smell, not a testing strategy.

---

## Formatting

Fix all formatting lint errors (trailing spaces, tabs, newlines, indentation) using auto-fix when available. All TypeScript/ESLint warnings and errors **must** be resolved.

---

## Code Style Check — mandatory before every PR

CI (`.github/workflows/static-checks.yml`) blocks a PR on **ESLint**, **Prettier**,
and **import sorting**, each evaluated against the files your branch changed
relative to the PR base. These are not advisory. Run them locally before pushing —
never discover them from a red CI run.

### The one-command path

`scripts/static-checks.mts` is a local mirror of that CI job: it derives the changed
file list itself and runs the same per-file checks plus the path-gated tree-wide ones.
Prefer it — it cannot make the scoping mistake the manual commands can:

```bash
node scripts/static-checks.mts --against release/26P4_dev
```

`npm run static-checks` scopes to the staged diff (what the pre-commit hook runs);
`npm run static-checks:full` adds the slow gates. Note that `--full` still includes
`i18n` and `depcheck`, the two gates **this fork removed from CI** because they
mis-flag TARS locale keys and TARS-only dependencies — read their output as advisory,
or pass `--skip i18n,depcheck`. Check ids: `eslint`, `prettier`, `imports`,
`eslint-config`, `json`, `circular-deps`, `typecheck`, `config-tests`, `i18n`,
`depcheck`.

The explicit-file-list commands below remain the ground truth for what CI runs, and
are what you reach for when you need to re-run a single check on a single file.

### Collect your changed files first

From the repo root, on your feature branch. Diffing the merge-base against the
working tree covers both committed and uncommitted work, so this is a superset
of what CI inspects:

```bash
git diff --name-only --diff-filter=ACMRTUXB "$(git merge-base release/26P4_dev HEAD)" | grep -E '^(api|client|packages)/.*\.(js|jsx|ts|tsx)$' > /tmp/style-files.txt; wc -l < /tmp/style-files.txt
```

**If that file is empty, stop — do not run the commands below.** With no path
arguments these tools operate on the entire repository, which is exactly the
failure mode described under "Never run repo-wide formatters".

### Then run the three blocking checks

```bash
node scripts/sort-imports.mts $(cat /tmp/style-files.txt)
```

```bash
npx prettier --write $(cat /tmp/style-files.txt)
```

```bash
npx eslint --config eslint.config.mjs --no-warn-ignored --max-warnings=0 -- $(cat /tmp/style-files.txt)
```

`sort-imports` and `prettier` rewrite in place; ESLint must exit 0 with **zero**
warnings. Re-run after any fix. Then typecheck whatever you touched:

```bash
npx tsc --noEmit -p packages/data-provider/tsconfig.json
npx tsc --noEmit -p packages/data-schemas/tsconfig.json
npx tsc --noEmit -p packages/api/tsconfig.json
cd client && npx tsc --noEmit
```

Typecheck is where our TARS code has historically broken CI: a missing
`translation.json` key makes `localize()` reject the argument, a schema field
added without extending its interface fails `data-schemas`, and a shared
primitive's required ARIA prop fails `client`. All of those are caught here in
seconds.

### The pre-commit hook is the safety net, not the plan

`.husky/pre-commit` runs `lint-staged` (Prettier + import sort on the exact staged
content), then `node scripts/static-checks.mts --skip eslint,prettier,imports` for the
rest of the CI job, gated on the paths the commit touches. `STATIC_CHECKS_FULL=1`
adds the slow gates. It is installed by the root `prepare` script on `npm install` /
`npm ci`. Verify once per clone:

```bash
npm run prepare && git config core.hooksPath
```

It must print `.husky/_`. **Never commit with `--no-verify`.** The hook only
covers staged files, so it is a backstop for the command above, not a substitute.

### Never run repo-wide formatters

`npm run sort-imports`, `npm run format`, and `eslint . --fix` with no path
argument rewrite the whole tree — roughly 200 upstream files carry pre-existing
import drift. Rewriting them creates a merge/rebase minefield against upstream
LibreChat for zero benefit. **Always pass an explicit file list scoped to your
own changes**, exactly as the command above does.

### What `static-checks.yml` does and does not cover

It gates on ESLint, Prettier, import sorting, the ESLint-config regression
sweep, the config-migration tests, and a smoke test of `scripts/static-checks.mts`
itself (the `runner` filter — keep the script's `FILTERS` block in sync with the
workflow's `paths-filter` block). The unused-i18n-key scan and the depcheck
sweep were removed from this fork — they could not see TARS locale keys or
TARS-only dependencies, and they cost more runtime than the rest of the workflow
combined. Nothing checks for unused locale keys or stale dependencies on a PR
now; audit those locally when it matters.

See `.github/workflows/README.md` for the full CI policy of this fork.
