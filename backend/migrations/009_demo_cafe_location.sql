-- The first demo cafe gets a place on the map (near NSU) so the cafe ring has something to measure.
UPDATE merchants SET lat = 23.8165, lng = 90.4262 WHERE business_name = 'Campus Brew Cafe' AND lat IS NULL;
