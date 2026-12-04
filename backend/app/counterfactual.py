from collections.abc import Iterable
from dataclasses import dataclass
from math import hypot

from .models import (
    Alternatives,
    Point,
    ProfileAlternative,
    Proposal,
    Sector,
    WaypointAlternative,
)


@dataclass(frozen=True)
class Candidate:
    proposal: Proposal
    shift: float | None = None


def candidates(proposal: Proposal, sector: Sector) -> tuple[Candidate, ...]:
    profile = next(profile for profile in sector.profiles if profile.id == proposal.profile_id)
    waypoint = next(waypoint for waypoint in sector.waypoints if waypoint.id == proposal.waypoint_id)
    profiles = [
        Candidate(proposal.model_copy(update={"profile_id": item.id}))
        for item in sector.profiles
        if item.buffer < profile.buffer
    ]
    waypoints = [
        Candidate(
            proposal.model_copy(update={"waypoint_id": item.id}),
            hypot(item.x - waypoint.x, item.y - waypoint.y),
        )
        for item in sector.waypoints
        if item.approved_alternative and item.id != waypoint.id
    ]
    waypoints.sort(key=lambda item: (item.shift or 0, item.proposal.waypoint_id))
    return tuple(profiles + waypoints)


def select(cleared: Iterable[Candidate], sector: Sector) -> Alternatives:
    profile = None
    waypoint = None
    for candidate in cleared:
        if candidate.shift is None:
            if profile is None:
                profile = ProfileAlternative(profile_id=candidate.proposal.profile_id)
        elif waypoint is None:
            point = next(
                item for item in sector.waypoints if item.id == candidate.proposal.waypoint_id
            )
            waypoint = WaypointAlternative(
                waypoint_id=point.id,
                point=Point(x=point.x, y=point.y),
                shift=round(candidate.shift, 3),
            )
    return Alternatives(profile=profile, waypoint=waypoint)
