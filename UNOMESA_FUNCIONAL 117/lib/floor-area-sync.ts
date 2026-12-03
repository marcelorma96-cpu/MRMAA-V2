import {withAreaOccupancy} from './floor-area-occupancy';
import {floorEventArea,type EventArea,type FloorData,type FloorLayout} from './floor-plan';
import {areaPlacement,floorLevels} from './restaurant-map';

/** A read-only projection of the shared catalog. Only Save floor plan persists its layout. */
export function syncCatalogAreas(layout:FloorLayout,catalog:EventArea[]):FloorLayout {
 const seen=new Set<string>();
 const areas=layout.areas.map(area=>{
  const match=floorEventArea(area,catalog);
  if(!match)return area;
  seen.add(match.id);
  return area.eventAreaId===match.id&&area.name===match.name?area:{...area,eventAreaId:match.id,name:match.name,...(area.name!==match.name?{previousNames:[...new Set([...(area.previousNames||[]),area.name])]}:{})};
 });
 const missing=catalog.filter(area=>{if(seen.has(area.id))return false;seen.add(area.id);return true});
 if(!missing.length&&areas.every((area,i)=>area===layout.areas[i]))return layout;
 let next:FloorLayout={...layout,areas};
 if(!missing.length)return next;
 // Preserve legacy table geometry; empty catalog areas remain unplaced.
 next={...next,areas:next.areas.map(area=>area.placement||!layout.tables.some(t=>t.areaId===area.id)?area:{...area,placement:areaPlacement(layout,area)})};
 const levelId=floorLevels(layout)[0].id;
 for(const area of missing){
  const base=`catalog-${area.id}`;let id=base,suffix=1;
  while(next.areas.some(room=>room.id===id))id=`${base}-${suffix++}`;
  next={...next,areas:[...next.areas,{id,name:area.name,eventAreaId:area.id,levelId}]};
 }
 return next;
}

export function floorWithCatalog(data:FloorData,catalog:EventArea[]):FloorData {
 const layout=syncCatalogAreas(data.layout,catalog);
 return withAreaOccupancy(layout===data.layout?data:{...data,layout});
}
