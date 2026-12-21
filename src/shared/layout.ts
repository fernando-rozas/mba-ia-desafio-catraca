import type { SessionUser } from './types.js';

export interface FlashMessage {
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface LayoutOptions {
  title: string;
  user?: SessionUser | null;
  body: string;
  flash?: FlashMessage | null;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderNavigation(user?: SessionUser | null): string {
  const links: string[] = ['<a href="/">Vitrine</a>'];

  if (!user) {
    links.push('<a href="/login">Entrar</a>');
    links.push('<a href="/signup" class="nav-cta">Criar conta</a>');
  } else if (user.role === 'participant') {
    links.push('<a href="/my-tickets">Meus ingressos</a>');
    links.push(`<span class="nav-user">${escapeHtml(user.name)}</span>`);
    links.push(
      '<form method="POST" action="/logout" class="nav-logout-form"><button type="submit" class="btn-link">Sair</button></form>'
    );
  } else if (user.role === 'organizer') {
    links.push('<a href="/organizer/events">Meus eventos</a>');
    links.push(
      `<span class="nav-user">${escapeHtml(user.name)} <span class="badge badge-organizer">Organizador</span></span>`
    );
    links.push(
      '<form method="POST" action="/logout" class="nav-logout-form"><button type="submit" class="btn-link">Sair</button></form>'
    );
  }

  return `
    <header class="site-header">
      <div class="container header-inner">
        <a href="/" class="brand">Catraca</a>
        <nav class="site-nav" aria-label="Navegação principal">
          ${links.join('\n          ')}
        </nav>
      </div>
    </header>
  `;
}

export function renderLayout(options: LayoutOptions): string {
  const { title, user = null, body, flash = null } = options;

  const flashHtml = flash
    ? `<div class="alert alert-${flash.type}" role="alert">${escapeHtml(flash.message)}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — Catraca</title>
  <style>
    :root {
      --bg: #f6f7f9;
      --surface: #ffffff;
      --border: #dcdfe4;
      --text: #1b2230;
      --muted: #5a6475;
      --primary: #1d4ed8;
      --primary-hover: #1e40af;
      --danger: #b91c1c;
      --danger-bg: #fef2f2;
      --success: #15803d;
      --success-bg: #f0fdf4;
      --info: #1d4ed8;
      --info-bg: #eff6ff;
      --warning: #b45309;
      --warning-bg: #fffbeb;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    a { color: var(--primary); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .container {
      max-width: 960px;
      margin: 0 auto;
      padding: 0 16px;
    }
    .site-header {
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      margin-bottom: 24px;
    }
    .header-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: 60px;
      gap: 16px;
      flex-wrap: wrap;
      padding-top: 8px;
      padding-bottom: 8px;
    }
    .brand {
      font-weight: 700;
      font-size: 1.25rem;
      color: var(--text);
      letter-spacing: -0.02em;
    }
    .brand:hover { text-decoration: none; }
    .site-nav {
      display: flex;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .site-nav a {
      font-weight: 500;
      color: var(--text);
    }
    .site-nav a.nav-cta {
      background: var(--primary);
      color: #ffffff;
      padding: 6px 12px;
      border-radius: 6px;
    }
    .site-nav a.nav-cta:hover {
      background: var(--primary-hover);
      text-decoration: none;
    }
    .nav-user {
      color: var(--muted);
      font-size: 0.92rem;
    }
    .nav-logout-form {
      display: inline;
      margin: 0;
    }
    .btn-link {
      background: none;
      border: 1px solid var(--border);
      color: var(--text);
      padding: 4px 10px;
      border-radius: 6px;
      cursor: pointer;
      font-size: 0.9rem;
    }
    .btn-link:hover {
      background: var(--bg);
    }
    main {
      padding-bottom: 48px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 20px;
      margin-bottom: 16px;
    }
    .form-card {
      max-width: 460px;
      margin: 0 auto;
    }
    .form-group {
      margin-bottom: 14px;
    }
    label {
      display: block;
      font-weight: 600;
      margin-bottom: 4px;
      font-size: 0.92rem;
    }
    input[type="text"],
    input[type="email"],
    input[type="password"],
    input[type="number"],
    input[type="datetime-local"] {
      width: 100%;
      padding: 9px 11px;
      border: 1px solid var(--border);
      border-radius: 6px;
      font-size: 1rem;
      background: #ffffff;
      color: var(--text);
    }
    button, .btn {
      display: inline-block;
      background: var(--primary);
      color: #ffffff;
      border: none;
      padding: 9px 16px;
      border-radius: 6px;
      font-size: 0.95rem;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover, .btn:hover {
      background: var(--primary-hover);
      text-decoration: none;
    }
    .btn-secondary {
      background: #4b5563;
    }
    .btn-secondary:hover {
      background: #374151;
    }
    .btn-danger {
      background: var(--danger);
    }
    .btn-danger:hover {
      background: #991b1b;
    }
    .alert {
      padding: 12px 14px;
      border-radius: 6px;
      margin-bottom: 16px;
      font-weight: 500;
      border: 1px solid transparent;
    }
    .alert-error {
      background: var(--danger-bg);
      color: var(--danger);
      border-color: #fecaca;
    }
    .alert-success {
      background: var(--success-bg);
      color: var(--success);
      border-color: #bbf7d0;
    }
    .alert-info {
      background: var(--info-bg);
      color: var(--info);
      border-color: #bfdbfe;
    }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 600;
      background: #e5e7eb;
      color: var(--text);
    }
    .badge-organizer {
      background: #dbeafe;
      color: #1e40af;
    }
    .badge-status-draft {
      background: var(--warning-bg);
      color: var(--warning);
    }
    .badge-status-published {
      background: var(--success-bg);
      color: var(--success);
    }
    .badge-status-cancelled {
      background: var(--danger-bg);
      color: var(--danger);
    }
    .badge-ticket-pending {
      background: var(--warning-bg);
      color: var(--warning);
    }
    .badge-ticket-confirmed {
      background: var(--success-bg);
      color: var(--success);
    }
    .badge-ticket-declined {
      background: var(--danger-bg);
      color: var(--danger);
    }
    .badge-ticket-cancelled {
      background: var(--danger-bg);
      color: var(--danger);
    }
    .badge-ticket-refunded {
      background: var(--info-bg);
      color: var(--info);
    }
    .purchase-form {
      display: flex;
      align-items: flex-end;
      gap: 12px;
      flex-wrap: wrap;
    }
    .purchase-form-field {
      flex: 1 1 240px;
      max-width: 320px;
    }
    .dashboard-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 12px;
      margin: 0;
    }
    .dashboard-metric {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 12px 14px;
    }
    .dashboard-metric dt {
      font-size: 0.8rem;
      color: var(--muted);
      font-weight: 600;
    }
    .dashboard-value {
      margin: 4px 0 0;
      font-size: 1.25rem;
      font-weight: 700;
      color: var(--text);
    }
    .checkin-form {
      display: flex;
      align-items: flex-end;
      gap: 12px;
      flex-wrap: wrap;
    }
    .checkin-form-field {
      flex: 1 1 240px;
      max-width: 320px;
      margin-bottom: 0;
    }
    .page-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }
    .header-actions {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .inline-action-form {
      display: inline;
      margin: 0;
    }
    .eyebrow {
      margin: 0 0 4px;
      font-size: 0.8rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
    }
    .event-card-header {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .event-price {
      font-size: 1.15rem;
      font-weight: 700;
      color: var(--primary);
    }
    .event-meta {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 12px;
      margin: 0;
    }
    .event-meta dt {
      font-size: 0.8rem;
      color: var(--muted);
      font-weight: 600;
    }
    .event-meta dd {
      margin: 2px 0 0;
      font-weight: 500;
    }
    .event-action-slot {
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid var(--border);
    }
    .sold-out-label {
      display: inline-block;
      margin: 0;
      padding: 6px 12px;
      border-radius: 6px;
      background: var(--danger-bg);
      color: var(--danger);
      font-weight: 700;
    }
    code {
      background: #f1f5f9;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 0.9em;
    }
    .muted {
      color: var(--muted);
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th, td {
      text-align: left;
      padding: 10px 8px;
      border-bottom: 1px solid var(--border);
    }
    h1 { margin-top: 0; font-size: 1.6rem; }
    h2 { margin-top: 0; font-size: 1.25rem; }
  </style>
</head>
<body>
  ${renderNavigation(user)}
  <main class="container">
    ${flashHtml}
    ${body}
  </main>
</body>
</html>`;
}
