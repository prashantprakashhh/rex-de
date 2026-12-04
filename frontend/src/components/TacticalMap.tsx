import L, { type LatLngTuple, type Marker as LeafletMarker } from "leaflet";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  Circle, CircleMarker, MapContainer, Marker, Polyline, Rectangle, Tooltip, useMap, useMapEvents,
} from "react-leaflet";
import type { Evaluation, Point, Proposal, Sector, Waypoint, ZoneKind } from "../types";

const bounds: L.LatLngBoundsExpression = [[0, 0], [1000, 1000]];
const grid = Array.from({ length: 9 }, (_, i) => (i + 1) * 100);
const targetIcon = L.divIcon({ className: "target-icon", iconSize: [27, 27] });
export const ZONE_SYMBOLS: Record<ZoneKind, { glyph: string; label: string }> = {
  hospital: { glyph: "+", label: "Hospital" },
  school: { glyph: "S", label: "School" },
  infrastructure: { glyph: "P", label: "Infrastructure" },
  exclusion: { glyph: "×", label: "Practice exclusion" },
  community: { glyph: "•", label: "Community" },
};
const zoneIcon = (kind: ZoneKind, state: "" | "focus" | "veto") => L.divIcon({
  className: `zone-icon zone-${kind}${state ? ` zone-${state}` : ""}`,
  html: `<span aria-hidden="true">${ZONE_SYMBOLS[kind].glyph}</span>`, iconSize: [17, 17],
});
const zoneIcons = Object.fromEntries((Object.keys(ZONE_SYMBOLS) as ZoneKind[]).map((kind) => [kind, {
  "": zoneIcon(kind, ""), focus: zoneIcon(kind, "focus"), veto: zoneIcon(kind, "veto"),
}])) as Record<ZoneKind, Record<"" | "focus" | "veto", L.DivIcon>>;
const xy = (point: Point): LatLngTuple => [point.y, point.x];
const COLORS = { pending: "#FFCE00", cleared: "#16A34A", veto: "#DD0000", gold: "#D4AF37", focus: "#FFCE00" };

type Props = {
  sector: Sector;
  proposal: Proposal;
  evaluation: Evaluation | null;
  focusZone: string | null;
  onFocusZone: (id: string | null) => void;
  onWaypoint: (id: string) => void;
  technical: boolean;
};

function FitGrid() {
  const map = useMap();
  useEffect(() => {
    const fit = () => map.invalidateSize().fitBounds(bounds, { padding: [18, 18], animate: false });
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

function Corridor({ route, buffer, color, verdict }: {
  route: LatLngTuple[]; buffer: number; color: string; verdict: boolean | undefined;
}) {
  const map = useMap();
  const [zoom, setZoom] = useState(map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  return (
    <>
      <Polyline positions={route} interactive={false} pathOptions={{
        color, opacity: 0.19, weight: 2 * buffer * L.CRS.Simple.scale(zoom), lineCap: "round", lineJoin: "round",
      }} />
      <Polyline positions={route} interactive={false} pathOptions={{
        color, opacity: 0.94, weight: 2, dashArray: verdict === false ? "6 5" : undefined,
      }} />
    </>
  );
}

function EditableWaypoint({ waypoint, available, onWaypoint }: {
  waypoint: Waypoint; available: Waypoint[]; onWaypoint: (id: string) => void;
}) {
  const marker = useRef<LeafletMarker>(null);
  const snap = () => {
    if (!marker.current) return;
    const position = marker.current.getLatLng();
    const distance = (item: Waypoint) => (item.x - position.lng) ** 2 + (item.y - position.lat) ** 2;
    const best = available.reduce((closest, item) => distance(item) < distance(closest) ? item : closest, waypoint);
    marker.current.setLatLng(xy(best));
    onWaypoint(best.id);
  };
  return (
    <Marker ref={marker} position={xy(waypoint)} icon={targetIcon} draggable keyboard={false} zIndexOffset={400}
      eventHandlers={{ dragend: snap }}>
      <Tooltip direction="top" offset={[0, -12]}>{waypoint.label} · drag to snap</Tooltip>
    </Marker>
  );
}

function Legend() {
  return (
    <div className="map-legend" aria-hidden="true">
      <span><i className="legend-line legend-clear" /> Safe route</span>
      <span><i className="legend-line legend-veto" /> Blocked route</span>
      <span><i className="legend-line legend-shift" /> Suggested waypoint</span>
      <span><i className="legend-ring" /> Sensitive-site margin</span>
      {(Object.keys(ZONE_SYMBOLS) as ZoneKind[]).map((kind) => (
        <span key={kind}><i className={`legend-glyph zone-${kind}`}>{ZONE_SYMBOLS[kind].glyph}</i>{ZONE_SYMBOLS[kind].label}</span>
      ))}
    </div>
  );
}

export function TacticalMap({ sector, proposal, evaluation, focusZone, onFocusZone, onWaypoint, technical }: Props) {
  const waypoint = sector.waypoints.find((item) => item.id === proposal.waypoint_id);
  const profile = sector.profiles.find((item) => item.id === proposal.profile_id);
  if (!waypoint || !profile) throw new Error("Proposal references an unavailable training selection.");
  const verdict = evaluation?.audit.conforms;
  const safe = evaluation?.audit.alternatives.waypoint;
  const color = verdict === undefined ? COLORS.pending : verdict ? COLORS.cleared : COLORS.veto;
  const buffer = profile.buffer + (proposal.extra_buffer ? sector.extra_margin : 0);
  const rejectedZones = new Set(evaluation?.audit.violations.map((item) => item.zone_id));
  const route = [xy(sector.launch), xy(waypoint), xy(sector.destination)];
  const closest = evaluation?.clearances[0];
  const closestZone = sector.zones.find((zone) => zone.id === closest?.zone_id);

  return (
    <div className="map-view">
      <div className="map-stage">
        <MapContainer crs={L.CRS.Simple} center={[500, 500]} zoom={-1} minZoom={-5} maxZoom={2}
          maxBounds={[[-120, -120], [1120, 1120]]} zoomSnap={0.25}
          scrollWheelZoom={false} attributionControl={false}>
          <FitGrid />
          <Rectangle bounds={bounds} interactive={false}
            pathOptions={{ color: "#343943", weight: 1, fillColor: "#121417", fillOpacity: 0.72 }} />
          {grid.map((value) => (
            <Polyline key={`x${value}`} positions={[[0, value], [1000, value]]} interactive={false}
              pathOptions={{ color: "#262A33", weight: 1, opacity: 0.8 }} />
          ))}
          {grid.map((value) => (
            <Polyline key={`y${value}`} positions={[[value, 0], [value, 1000]]} interactive={false}
              pathOptions={{ color: "#262A33", weight: 1, opacity: 0.8 }} />
          ))}
          {sector.zones.map((zone) => {
            const affected = rejectedZones.has(zone.id);
            const focused = focusZone === zone.id;
            const stroke = focused ? COLORS.focus : affected || zone.kind === "exclusion" ? COLORS.veto : COLORS.gold;
            return (
              <Fragment key={zone.id}>
                <Circle center={xy(zone)} radius={zone.radius} interactive={false} pathOptions={{
                    color: stroke, weight: affected || focused ? 2 : 1, opacity: affected || focused ? 1 : 0.55,
                    fillColor: affected ? COLORS.veto : stroke, fillOpacity: affected ? 0.22 : focused ? 0.16 : 0.08,
                  }} />
                {proposal.sensitive_sites && zone.sensitive_margin !== null && (
                  <Circle center={xy(zone)} radius={zone.radius + zone.sensitive_margin}
                    interactive={false} pathOptions={{
                      color: affected ? COLORS.veto : COLORS.gold, weight: 1.5, dashArray: "4 4", fill: false,
                    }} />
                )}
                {focused && (
                  <Circle center={xy(zone)} radius={zone.radius + buffer} interactive={false} pathOptions={{
                    color: COLORS.focus, weight: 1, dashArray: "2 4", fill: false, opacity: 0.9,
                  }} />
                )}
              </Fragment>
            );
          })}
          <Corridor route={route} buffer={buffer} color={color} verdict={verdict} />
          {safe && (
            <>
              <Polyline positions={[xy(waypoint), xy(safe.point)]} interactive={false}
                pathOptions={{ color: "#FFCE00", weight: 2, dashArray: "5 5" }} />
              <CircleMarker center={xy(safe.point)} radius={8} pathOptions={{
                color: "#16A34A", fillColor: "#0A0B0D", fillOpacity: 1, weight: 2,
              }} eventHandlers={{ click: () => onWaypoint(safe.waypoint_id) }}>
                <Tooltip direction="right">Suggested safe waypoint · {safe.shift} m away · click to use it</Tooltip>
              </CircleMarker>
            </>
          )}
          {sector.zones.map((zone) => {
            const state = rejectedZones.has(zone.id) ? "veto" : focusZone === zone.id ? "focus" : "";
            return (
              <Marker key={`${zone.id}-${state}`} position={xy(zone)} icon={zoneIcons[zone.kind][state]} keyboard={false}
                eventHandlers={{ mouseover: () => onFocusZone(zone.id), mouseout: () => onFocusZone(null) }}>
                <Tooltip direction="top" permanent={focusZone === zone.id}>
                  <strong>{zone.label}</strong><br />{ZONE_SYMBOLS[zone.kind].label} · radius {zone.radius} m
                  {zone.sensitive_margin !== null && ` · sensitive +${zone.sensitive_margin} m`}<br />
                  {zone.policies.map((policy) => policy.split(" / ")[0]).join(" · ")}
                </Tooltip>
              </Marker>
            );
          })}
          {[sector.launch, sector.destination].map((point) => (
            <CircleMarker key={point.id} center={xy(point)} radius={5}
              pathOptions={{ color: "#F4F4F5", weight: 1.5, fillColor: "#0A0B0D", fillOpacity: 1 }}>
              <Tooltip permanent direction={point.id === sector.launch.id ? "left" : "right"} className="endpoint-label">
                {point.label}
              </Tooltip>
            </CircleMarker>
          ))}
          {sector.waypoints.filter((item) => item.id !== waypoint.id).map((item) => (
            <CircleMarker key={item.id} center={xy(item)} radius={item.approved_alternative ? 4 : 3}
              pathOptions={{
                color: item.approved_alternative ? "#D4AF37" : "#9CA3AF", weight: 1, fillColor: "#0A0B0D", fillOpacity: 1,
              }}
              eventHandlers={{ click: () => onWaypoint(item.id) }}>
              <Tooltip direction="top">{item.label}{item.approved_alternative ? " · pre-approved" : ""} · click to route via here</Tooltip>
            </CircleMarker>
          ))}
          <EditableWaypoint waypoint={waypoint} available={sector.waypoints} onWaypoint={onWaypoint} />
        </MapContainer>
        <Legend />
        <div className={`map-verdict ${verdict === undefined ? "is-pending" : verdict ? "is-clear" : "is-veto"}`} aria-hidden="true">
          {verdict === undefined ? "Checking…" : verdict ? "✓ Route cleared" : `✕ Route blocked · ${rejectedZones.size} zone${rejectedZones.size === 1 ? "" : "s"} too close`}
        </div>
        <div className="map-reference"><span aria-hidden="true">↑</span> +Y <span className="map-reference-rule" /> +X →</div>
      </div>
      <div className="map-footer">
        <span><b>ROUTE</b> Launch → {waypoint.label.split(" / ")[0]} → Arrival</span>
        <span><b>SAFETY BUFFER</b> {buffer} m</span>
        {closest && closestZone && (
          <span className={closest.margin <= 0 ? "footer-veto" : undefined}>
            <b>CLOSEST ZONE</b> {closestZone.label} ({closest.margin > 0 ? "+" : ""}{closest.margin.toFixed(1)} m)
          </span>
        )}
        {technical && <span><b>GRID</b> 100 grid m / division</span>}
      </div>
      <p className="footer-note">Hover a zone to highlight it everywhere. Click a dot to route via it. Exercise only, not for navigation.</p>
    </div>
  );
}
