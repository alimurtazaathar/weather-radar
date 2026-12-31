# Weather-Aware Truck Routing

Helps a truck driver compare routes for one trip and choose the safest, based on forecast weather, load weight and travel time.

## Language

**Route Option**:
One of the three candidate paths between a trip's origin and destination.
_Avoid_: Alternative, path

**Checkpoint**:
A point on a **Route Option** where forecast weather is evaluated for the hour the truck is expected to arrive. Origin and destination are always checkpoints.
_Avoid_: Waypoint, stop, sample

**Segment**:
The stretch of road a **Checkpoint** represents, reaching halfway to each neighbouring checkpoint.
_Avoid_: Leg, section

**Risk Level**:
The rating of a **Checkpoint**, set by its worst hazard after load rules: Low, Moderate, High, Severe or No Travel.
_Avoid_: Risk score, severity

**Average Risk**:
The mean **Risk Level** of a **Route Option**, weighted by **Segment** miles, counting Low as 0 and No Travel as 4.
_Avoid_: Risk score

**Unknown**:
The state of a **Checkpoint** whose forecast is missing or incomplete, unless a known hazard is already Severe or No Travel. It is not a **Risk Level** and is never shown as Low.
_Avoid_: No data, N/A

**Long Detour**:
A **Route Option** taking more than 1.4 times the driving time of the fastest one, offered only when too few quicker options exist.
_Avoid_: Slow route

**Rest Stop**:
A legally required pause in driving that delays arrival at every later **Checkpoint**.
_Avoid_: Break, layover

**Corridor**:
The band of land around all three **Route Options** where forecast weather is shown.
_Avoid_: Area, region

**Load**:
The weight of the cargo alone, excluding truck and trailer.
_Avoid_: Weight, gross weight
