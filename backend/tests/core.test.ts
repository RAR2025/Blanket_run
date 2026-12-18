import { describe,it,expect } from 'vitest';
import { haversineKm } from '../src/utils/geo.js';
import { assertInventory } from '../src/modules/inventory/service.js';
describe('core domain rules',()=>{
  it('calculates straight-line Mumbai to Navi Mumbai distance',()=>expect(haversineKm({latitude:19.076,longitude:72.8777},{latitude:19.033,longitude:73.0297})).toBeGreaterThan(10));
  it('rejects inconsistent inventory totals',()=>expect(()=>assertInventory({totalQty:10,reservedQty:1,inTransitQty:1,unavailableQty:0,availableQty:9})).toThrow());
  it('accepts consistent inventory totals',()=>expect(()=>assertInventory({totalQty:10,reservedQty:1,inTransitQty:2,unavailableQty:1,availableQty:6})).not.toThrow());
});
