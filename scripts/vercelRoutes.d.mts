export interface VercelRoute {
  src?: string;
  dest?: string;
  handle?: string;
  headers?: Record<string, string>;
  continue?: boolean;
}

export function buildContentSecurityPolicy(supabaseUrl: string): string;
export function buildRoutes(supabaseUrl: string): VercelRoute[];
