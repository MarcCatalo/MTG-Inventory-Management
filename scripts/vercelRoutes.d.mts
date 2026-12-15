export interface VercelRoute {
  src?: string;
  dest?: string;
  handle?: string;
  headers?: Record<string, string>;
  continue?: boolean;
}

export function buildContentSecurityPolicy(supabaseUrl: string, imageOrigin?: string | null): string;
export function buildRoutes(supabaseUrl: string, imageOrigin?: string | null): VercelRoute[];
