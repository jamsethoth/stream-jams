import type { ReactNode } from "react";
import {
  diagnosticParam,
  managementRoutes,
  primaryRouteIds,
  type ManagementPageContext,
  type ManagementRoute,
  type ManagementRouteId,
  type ManagementRouteOf,
  type NavigableRouteId,
  type QueryParam
} from "./management-route-table.js";

export type { ManagementPageContext, ManagementRoute, ManagementRouteId, NavigableRouteId } from "./management-route-table.js";

export interface ManagementRouteDefinition<Id extends ManagementRouteId = ManagementRouteId> {
  readonly id: Id;
  readonly label: string;
  readonly title: string;
  readonly description: string;
  readonly path: string;
  readonly breadcrumbs: readonly string[];
  readonly childRoutes: readonly ManagementRouteDefinition<NavigableRouteId>[];
  readonly focused: boolean;
}

const routeIds = Object.keys(managementRoutes) as ManagementRouteId[];

export const managementPrimaryRoutes: readonly ManagementRouteDefinition<NavigableRouteId>[] = primaryRouteIds.map((id) => routeDefinition(id));

export function parseManagementRoute(pathname: string): ManagementRoute {
  const fragmentIndex = pathname.indexOf("#");
  const pathAndQuery = fragmentIndex === -1 ? pathname : pathname.slice(0, fragmentIndex);
  const fragment = fragmentIndex === -1 ? "" : pathname.slice(fragmentIndex + 1);
  const queryIndex = pathAndQuery.indexOf("?");
  const pathWithoutQuery = queryIndex === -1 ? pathAndQuery : pathAndQuery.slice(0, queryIndex);
  const search = new URLSearchParams(queryIndex === -1 ? "" : pathAndQuery.slice(queryIndex + 1));
  const matched = matchPath(pathWithoutQuery.endsWith("/") ? pathWithoutQuery.slice(0, -1) : pathWithoutQuery);
  if (matched === null) {
    return { id: "home" };
  }

  const route: Record<string, unknown> = { ...matched };
  for (const [field, param] of queryParams(matched.id)) {
    const raw = search.get(param.name);
    const value = raw === null ? undefined : param.parse(raw);
    if (value !== undefined) route[field] = value;
  }
  if (fragment !== "") route.fragment = fragment;
  // The table's types require an entry to declare exactly its route's params.
  return route as unknown as ManagementRoute;
}

export function formatManagementRoute(route: ManagementRoute): string {
  const values = route as unknown as Readonly<Record<string, unknown>>;
  const search = new URLSearchParams();
  for (const [field, param] of queryParams(route.id)) {
    if (values[field] !== undefined) search.set(param.name, param.format(values[field]));
  }
  const query = search.toString();
  const path = managementRoutes[route.id].path.replace(/:(\w+)$/u, (_match, param: string) => encodeURIComponent(String(values[param])));
  const pathAndQuery = query === "" ? path : `${path}?${query}`;
  return route.fragment === undefined ? pathAndQuery : `${pathAndQuery}#${route.fragment}`;
}

export function getManagementRouteDefinition(route: ManagementRoute): ManagementRouteDefinition {
  return routeDefinition(route.id);
}

export function getManagementPage<Id extends ManagementRouteId>(
  route: ManagementRouteOf<Id>,
  context: ManagementPageContext
): { readonly loading: string; readonly page: ReactNode } {
  const entry = managementRoutes[route.id];
  return { loading: entry.loading, page: entry.render(route, context) };
}

function routeDefinition<Id extends ManagementRouteId>(id: Id): ManagementRouteDefinition<Id> {
  const childRoutes = (managementRoutes[id].children ?? []).map((childId) => {
    const child = ownDefinition(childId);
    // A group's own page is listed under its title, because its label names the group.
    return childId === id ? { ...child, label: child.title } : child;
  });
  return { ...ownDefinition(id), childRoutes };
}

function ownDefinition<Id extends ManagementRouteId>(id: Id): ManagementRouteDefinition<Id> {
  const { label, title, description, path, breadcrumbs = [label], focused = false } = managementRoutes[id];
  return { id, label, title, description, path, breadcrumbs, focused, childRoutes: [] };
}

/** Unknown paths open Home; null means a path param could not be decoded. */
function matchPath(pathname: string): { readonly id: ManagementRouteId } | null {
  for (const id of routeIds) {
    const [prefix = "", param] = managementRoutes[id].path.split(":");
    if (param === undefined) {
      if (pathname === prefix) return { id };
      continue;
    }
    const segment = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : "";
    if (segment === "" || segment.includes("/")) continue;
    const value = decodePathSegment(segment);
    return value === null ? null : { id, [param]: value };
  }
  return { id: "home" };
}

function queryParams(id: ManagementRouteId): [field: string, param: QueryParam<unknown>][] {
  // A route that lists diagnosticReferenceId itself keeps its position in the URL.
  return Object.entries({ ...managementRoutes[id].query, diagnosticReferenceId: diagnosticParam }) as [string, QueryParam<unknown>][];
}

function decodePathSegment(value: string): string | null {
  try {
    return decodeURIComponent(value);
  }
  // error-provenance: allow expected -- failure is intentionally converted to the bounded fallback at this boundary
  catch {
    return null;
  }
}
