import { readRouteTrack, type RouteTrack } from "../route-track";

export function useReviewRouteTrack(projectId: number): RouteTrack {
  return readRouteTrack(projectId);
}
