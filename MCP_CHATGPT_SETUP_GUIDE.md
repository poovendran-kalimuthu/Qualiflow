# Qualiflow QMS — ChatGPT Custom MCP Connector Setup Guide

This guide explains how to deploy, test, and connect the Qualiflow QMS Model Context Protocol (MCP) server to ChatGPT using OAuth 2.1 + PKCE.

---

## 1. Required Render Environment Variables

Add these environment variables in your Render Web Service → **Environment**:

| Variable | Description |
| --- | --- |
| `MCP_PUBLIC_BASE_URL` | Your public Render HTTPS URL without trailing slash (e.g. `https://qualiflow-api.onrender.com`) |
| `MCP_JWT_SECRET` | Strong random secret (at least 32 chars, separate from `JWT_SECRET`) used exclusively to sign MCP OAuth access tokens & consent CSRF tokens. **Required in `NODE_ENV=production`.** |

*(Existing required variables such as `MONGO_URI`, `JWT_SECRET`, `CORS_ORIGINS`, and `GOOGLE_DRIVE_*` remain unchanged.)*

---

## 2. OAuth 2.1 & Discovery Endpoints

The backend exposes standards-compliant MCP authorization & discovery endpoints:

- **MCP Streamable HTTP Endpoint**: `https://<MCP_PUBLIC_BASE_URL>/mcp`
- **Protected Resource Metadata (RFC 9728)**: `https://<MCP_PUBLIC_BASE_URL>/.well-known/oauth-protected-resource`
- **Authorization Server Metadata (RFC 8414)**: `https://<MCP_PUBLIC_BASE_URL>/.well-known/oauth-authorization-server`
- **Dynamic Client Registration (RFC 7591)**: `POST https://<MCP_PUBLIC_BASE_URL>/oauth/register`
- **Authorization + PKCE Consent**: `GET/POST https://<MCP_PUBLIC_BASE_URL>/oauth/authorize`
- **Token Exchange & Refresh**: `POST https://<MCP_PUBLIC_BASE_URL>/oauth/token`
- **Token Revocation**: `POST https://<MCP_PUBLIC_BASE_URL>/oauth/revoke`

---

## 3. Connecting Qualiflow in ChatGPT

1. Ensure your Qualiflow account has an Email & Password configured (in Qualiflow: **Account → Password Settings**).
2. In **Qualiflow → AI Integrations (MCP)** (Administrator only), confirm **MCP Active** is enabled and copy the **MCP Server Endpoint URL** (`https://<MCP_PUBLIC_BASE_URL>/mcp`).
3. Open **ChatGPT → Settings → Connectors → Create** (custom MCP connector / Developer mode).
4. Paste the **MCP Server Endpoint URL**: `https://<MCP_PUBLIC_BASE_URL>/mcp`.
5. Choose **OAuth** authentication (ChatGPT automatically discovers `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, and registers dynamically via `/oauth/register`).
6. When redirected to the Qualiflow OAuth consent screen, select the scopes (`qms:read`, `qms:reports`, `qms:automation`), sign in with your Qualiflow email & password, and click **Approve & Connect**.
7. Test connectivity in ChatGPT by asking: *"Check Qualiflow system status"* (`get_system_status`).

---

## 4. Local Testing with MCP Inspector

1. Start the Qualiflow backend locally (`npm --prefix backend run dev`).
2. Run MCP Inspector:
   ```bash
   npx @modelcontextprotocol/inspector
   ```
3. Set Transport Type to **Streamable HTTP** and URL to `http://localhost:5000/mcp`.
4. Complete the OAuth 2.1 + PKCE login prompt and inspect tool discovery (`tools/list`) and tool calls (`get_system_status`, `get_quality_summary`, etc.).
