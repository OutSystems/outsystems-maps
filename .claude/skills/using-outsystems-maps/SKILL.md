---
name: using-outsystems-maps
description: >-
  Explains how to use and extend OutSystems Maps from the outside: the public
  OutSystems.Maps API, the Google Maps and Leaflet providers, config objects,
  markers, shapes, directions, drawing tools, file and heatmap layers, search
  places, events, error codes and where each piece lives in src/. Use when asked
  how to create or configure a map, add markers or shapes, calculate directions,
  subscribe to map events, handle MAPS-* error codes, tell what only works on
  Google Maps, or find where to add a map feature.
---

# Using OutSystems Maps

OutSystems Maps is a TypeScript library that puts Google Maps and
Leaflet/OpenStreetMap behind one public API, `OutSystems.Maps`. It compiles to
one AMD module, `dist/OutSystemsMaps.js`. Read versions (library, Google Maps,
Leaflet, deck.gl) from the source and `package.json`; do not assume them.

## When to Use
- How to create, initialize, configure, update or destroy a map or one of its parts.
- Which `OutSystems.Maps.*` function to call, and with what arguments.
- What differs between the Google and Leaflet providers.
- Subscribing to events, reading `MAPS-*` error codes.
- Locating the code behind a public function, or where to add a map feature.

## When NOT to Use
- Writing or running E2E tests: they live in the separate private repository `outsystems-maps-tests`.
- Questions about OutSystems platform widgets that are not part of this library.

## Core rules (what makes this API different)

1. **Configs cross the API as JSON strings.** `CreateMap`, `AddMarker`,
   `CreateShape`, `SetDirections` and the other creators call `JSON.parse` on
   their `configs` or `options` argument. Pass `JSON.stringify(...)`, not an object.
2. **Config keys are copied as-is.** `AbstractConfiguration` copies every JSON
   key onto the config object, so the accepted keys are the public fields of the
   config class for the provider in use. See `schemas/outsystems-maps.config.schema.json`.
3. **Two error styles coexist.** Look-ups of an unknown id throw (`Map id:... not
   found`), and so does a duplicate id in `CreateMap`/`CreateShape`/`CreateMarker`.
   Marker functions (`AddMarker`, `RemoveMarker`, `RemoveAllMarkers`,
   `RemoveAllMarkersCreatedByAPI`, `RemoveMarkerFromCluster`,
   `MarkerManager.Events.Subscribe`, `UnsubscribeByMarkerId`) and the Directions
   functions `LoadPlugin`, `SetDirections` (a Promise) and `RemoveDirections`
   instead return a JSON string shaped `{ isSuccess, message, code }`
   (`OSFramework.Maps.OSStructures.ReturnMessage`). Check `isSuccess` on those.
4. **Configuration and provider problems arrive as events, not exceptions.** They
   are raised through the `OnError` event with a `MAPS-*` code from
   `OSFramework.Maps.Enum.ErrorCodes` (see `schemas/outsystems-maps.api.json`).
5. **A map is addressed by its unique id or its widget id.** `GetMapById` accepts
   either; if several maps share a widget id (page change), the last created wins.
6. **Legacy forwarders are deprecated.** The top-level `MapAPI.*` and
   `PlacesAPI.*` namespaces only log "This API is deprecated please use the new
   api" and call `OutSystems.Maps.MapAPI.*` / `OutSystems.Maps.PlacesAPI.*`. Use
   the `OutSystems.Maps` ones.

## Map lifecycle

Order: `CreateMap`, `InitializeMap`, later `RemoveMap`. Parts (markers, shapes,
drawing tools, layers) added before `InitializeMap` are built by it; parts added
once the map is ready are built immediately (`addMarker`, `addShape`, ... check
`isReady` in both providers).

| Step | Call | Notes |
|---|---|---|
| Create | `OutSystems.Maps.MapAPI.MapManager.CreateMap(mapId, provider, mapType, configs)` | `provider` is `Google` or `Leaflet`; `mapType` is `Map` or `StaticMap`. Leaflet has no `StaticMap` and throws. Becomes the active map (`GetActiveMap()`). |
| Initialize | `MapManager.InitializeMap(mapId)` | Builds the provider map, then its markers, shapes, drawing tools and layers; the `Initialized` event follows. |
| Update | `MapManager.ChangeProperty(mapId, propertyName, value)` | An unknown property raises `OnError` with `MAPS-GEN-01001`. |
| Height | `MapManager.SetHeight(mapId, height)` | Sets the CSS variable `--map-height`; a plain number becomes px; `""` takes the parent's height. |
| Read | `GetMapById`, `GetMapCenter(mapId)` (JSON string), `GetAllMarkers`, `GetMapsFromPage` | |
| Clear | `RemoveMarkers(mapId)`, `RemoveFileLayers(mapId)` | |
| Destroy | `MapManager.RemoveMap(mapId)` | Always call on screen teardown. |

`MapManager.CreateMap` is the only creator that takes the provider; markers,
shapes and the rest find their map from the DOM or from the map id.

## Providers: what differs

| Feature | Google | Leaflet |
|---|---|---|
| Map, markers, shapes, directions, drawing tools | yes | yes |
| Static map | yes | no (factory throws) |
| File layer, heatmap layer | yes | no: the create call warns and returns `undefined` |
| Marker clusterer, `SetClusterRenderer`, `RemoveMarkerFromCluster` | yes | `SetClusterRenderer` throws; `RemoveMarkerFromCluster` returns an error response |
| Search places (`PlacesAPI`) | yes (only Google code exists) | no Leaflet code exists |
| `CreateMarker(mapId, markerId, configs)` | yes | throws "does not support this operation" |
| API key, localization, map style, advanced markers | yes | not in the Leaflet config class |

Google specifics (`src/Providers/Maps/Google/OSMap/OSMap.ts`):
- The page must contain a script element with id `google-maps-script` whose URL
  holds `key=<apiKey>&libraries...`. The config `apiKey` must equal it, otherwise
  `OnError` raises `MAPS-CFG-01002`. A rejected key raises `MAPS-LIB-01001`.
- `localization` can only be set once: changing it after the map is ready raises
  `MAPS-CFG-01003`. Changing `apiKey` to a non-empty value then raises `MAPS-CFG-01001`.
- `ChangeProperty` does not apply `useAdvancedMarkers` or `mapStyleId`. With advanced markers and no `mapStyleId`, the unique id is used.
- Drawing tools use Terra Draw by default. `DrawingToolsManager.SetUseTerraDraw(false)`
  asks for the native Google drawing tools, but at Google Maps 3.65 or later it
  falls back to Terra Draw with a console warning.

Leaflet specifics: tiles come from OpenStreetMap; the map is always created
`editable`. Directions need a routing plugin first (below).

## Parts of a map

Parts are created through their own managers and attach to the map they sit in:

| Part | Manager (`OutSystems.Maps.MapAPI.*`) | Create | Type enum |
|---|---|---|---|
| Marker | `MarkerManager` | `AddMarker`, `CreateMarker` (Google), `CreateMarkerByUniqueID` | `MarkerType`: `Marker`, `MarkerPopup` |
| Shape | `ShapeManager` | `CreateShape(shapeId, shapeType, configs)` | `ShapeType`: `Circle`, `Polygon`, `Polyline`, `Rectangle` |
| Drawing tools | `DrawingToolsManager` | `CreateDrawingTools`, `AddTool(toolId, type, configs)` | `DrawingToolsTypes` (lowercase values) |
| File layer | `FileLayerManager` | `CreateFileLayer` | |
| Heatmap layer | `HeatmapLayerManager` | `CreateHeatmapLayer(id, configs, useDeckgl = true)` | |
| Search places | `OutSystems.Maps.PlacesAPI.SearchPlacesManager` | `CreateSearchPlaces(id, configs, apiversion)`, `InitializeSearchPlaces` | |

Notes:
- Minimum path length per shape type is in `ShapeMinPath`: 3 for a polygon, 2 for a polyline.
- `ShapeManager.ContainsLocation` returns a JSON string. It cannot test a
  Polyline: both providers answer with the `Unsupported` code `MAPS-GEN-01003`
  (`responseConstants` in the API schema).
- `FileLayerManager.SetUseDeckglLoader` defaults to true: KML is rendered through deck.gl, not the Google `KmlLayer`.
- Marker popups: `OpenPopup`, `ClosePopup`, `RefreshPopup` act only if the marker has a popup.
- Every manager has `ChangeProperty`, `Get<Part>ById(id, raiseError = true)` and a remove function.

## Directions

```
Directions.LoadPlugin(mapId, providerName, apiKey)   // returns ReturnMessage JSON
Directions.SetDirections(mapId, JSON.stringify({ originRoute, destinationRoute,
  waypoints: [], travelMode, optimizeWaypoints,
  exclude: { avoidFerries, avoidHighways, avoidTolls } }))
Directions.GetLegsFromDirection(mapId) / GetTotalDistanceFromDirection / GetTotalDurationFromDirection
Directions.RemoveDirections(mapId)
```

Option names come from `OSFramework.Maps.OSStructures.Directions.Options`.
On Leaflet, `providerName` is a value of `Provider.Maps.Leaflet.Constants.Directions.Provider`
(`osrmv1`, `mapbox`, `graphHopper`), and an invalid `travelMode` returns
`MAPS-CFG-04001`. With Leaflet, `SetDirections` resolves when the request
starts; routing failures arrive later as `OnError` with `MAPS-LIB-04001`, once per
failed route, and the distance/duration functions then return 0.

## Events

Subscribe with the `Events` namespace of each manager (for example
`MapManager.Events.SubscribeByUniqueId(eventUniqueId, eventName, callback)`).
For maps, markers and shapes, if the target does not exist yet the handler is
queued and attached when it is created. Subscribe functions per manager:
`MapManager.Events` and `MarkerManager.Events` have `Subscribe` (documented as to
be removed) and `SubscribeByUniqueId`; `ShapeManager.Events` has `Subscribe` and
`SubscribeByEventUniqueId`; `DrawingToolsManager.Events` has
`SubscribeByToolUniqueId`; `FileLayerManager.Events` (`Subscribe`, documented as
to be removed) and `PlacesAPI.SearchPlacesManager.Events` have only `Subscribe`.
Listing the exact names: `schemas/outsystems-maps.api.json`. A map `Initialized`
handler added after the map is ready is invoked right away (asynchronously).
An unsupported event name raises `OnError` with `MAPS-GEN-01002`.

| Part | Event names (enum value) |
|---|---|
| Map | `Initialized`, `OnError`, `ProviderEvent`, `OnEventTriggered` (advanced format, to be deprecated) |
| Marker | `Initialized`, `ProviderEvent`, and the to-be-deprecated `OnClick`, `OnMouseover`, `OnMouseout`, `OnEventTriggered` |
| Shape | `Initialized`, `OnClick`, `ProviderEvent` |
| Drawing tools | `Initialized`, `ProviderEvent` |
| File layer | `Initialized`, `OnClick` |
| Search places | `Initialized`, `OnError`, `OnPlaceSelect` |

Callback shapes (`src/OSFramework/Maps/OSCallback/`, `MapEventsManager.trigger`):
map `(mapObj, widgetId)`; the map `OnError` handler receives
`(mapObj, widgetId, errorCode, ...extraMessages)`; marker `(mapId, markerId,
markerObj, ...args)`; shape `(mapId, shapeId, shapeObj, ...args)`.
Callbacks never receive provider event objects (ARCHITECTURE.md T5).

## Machine-readable reference

Generated from the source (regenerate with `npm run schemas:generate`):

- `schemas/outsystems-maps.api.json`: every exported function of the
  `OutSystems.Maps` namespaces with parameter types, all enums under
  `OSFramework.Maps` (including `ErrorCodes`) and `Provider` (for example the
  Leaflet Directions providers and travel modes) with values, and the `Success`
  and `Unsupported` response constants. Structures such as the Directions
  `Options` are not in it; read `src/OSFramework/Maps/OSStructures/`.
- `schemas/outsystems-maps.config.schema.json`: one definition per config class
  (map, marker, shape, drawing tools, layers, search places, per provider). All
  keys are optional. Fields typed as plain strings may accept only certain
  values that the source does not encode.

## Where things live

| You need | Look at |
|---|---|
| Public functions | `src/OutSystems/Maps/MapAPI/`, `src/OutSystems/Maps/PlacesAPI/` |
| Interfaces and abstract classes | `src/OSFramework/Maps/` |
| Provider selection | `src/OSFramework/Maps/OSMap/Factory.ts` (`MapFactory.MakeMap`) |
| Google, Leaflet implementations | `src/Providers/Maps/Google/`, `src/Providers/Maps/Leaflet/` |
| Terra Draw, deck.gl layers | `src/Providers/DrawingTools/`, `src/Providers/Layers/` |
| Error codes and enums | `src/OSFramework/Maps/Enum/` |
| Architecture and tenets T1 to T5 | `ARCHITECTURE.md` |

## Adding a map feature

Follow `CLAUDE.md` "Adding a new map feature": interface and abstract class in
`src/OSFramework/Maps/<Feature>/`, one implementation per provider, a factory,
then expose it in `src/OutSystems/Maps/MapAPI/<Feature>Manager.ts`. Never import
provider types into `OSFramework/` or `OutSystems/` (T1, T2). Provider options
are built in the provider's config class (`getProviderConfig`, T4).

## Common mistakes

❌ Passing an object: `CreateMap(id, "Google", "Map", { zoom: 10 })`
✅ Passing a string: `CreateMap(id, "Google", "Map", JSON.stringify({ zoom: 10 }))`

❌ Wrapping `AddMarker` in try/catch and assuming success otherwise.
✅ Parse the returned JSON and check `isSuccess`; on success `message` holds the new marker id.

❌ Calling a Google-only function on a Leaflet map (`SetClusterRenderer`, `CreateMarker`, heatmap or file layer).
✅ Check `map.providerType` first.

❌ Leaving the map alive on screen teardown.
✅ Call `MapManager.RemoveMap(mapId)`.

❌ Using the top-level `MapAPI.*` forwarders in new code.
✅ Call `OutSystems.Maps.MapAPI.*`.

## Verification

There are no unit tests (`npm test` fails by design). Run `npm run dev` and
check the affected provider, then `npm run build`.
