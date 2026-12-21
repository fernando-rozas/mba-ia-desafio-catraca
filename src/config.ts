function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const config = {
  get port(): number {
    return parsePositiveInt(process.env.PORT, 3000);
  },
  get databaseUrl(): string {
    return (
      process.env.DATABASE_URL ??
      'postgres://catraca:catraca@localhost:5432/catraca'
    );
  },
  get sessionSecret(): string {
    return process.env.SESSION_SECRET ?? 'catraca-local-session-secret-2026';
  },
  get partnerApiKey(): string {
    return process.env.PARTNER_API_KEY ?? 'catraca-partner-key-2026';
  },
  get paymentGatewayMode(): string {
    return process.env.PAYMENT_GATEWAY_MODE ?? 'simulated';
  },
  get gatewayFastMinMs(): number {
    return parsePositiveInt(process.env.GATEWAY_FAST_MIN_MS, 2000);
  },
  get gatewayFastMaxMs(): number {
    return parsePositiveInt(process.env.GATEWAY_FAST_MAX_MS, 5000);
  },
  get gatewaySlowMinMs(): number {
    return parsePositiveInt(process.env.GATEWAY_SLOW_MIN_MS, 30000);
  },
  get gatewaySlowMaxMs(): number {
    return parsePositiveInt(process.env.GATEWAY_SLOW_MAX_MS, 40000);
  },
  get timezone(): string {
    return process.env.TZ ?? 'America/Sao_Paulo';
  },
  get nodeEnv(): string {
    return process.env.NODE_ENV ?? 'development';
  }
};
