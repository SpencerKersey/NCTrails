# NCTrails
In-progress website which hosts a visual representation of all current or future trail projects in the state of North Carolina

!NOTICE! A versatiles file is currently needed but will not be in the future, until that is removed, this cannot be easily run on your own system unless you produce your own versatiles osm object.

You must repackage the frontend each time, and everything must use brotli compression.
This is something I will be attempting to move away from in the near future when I implement dynamic loading of items from the database to the user's frontend view.


Files are compressed as so:
    brotli -f routes.json
    brotli -f ...

You then need to place the compressed files and asset folder in a folder called frontend and then:
    tar -czvf frontend.br.tar.gz frontend/

Command to run the frontend after it is packaged:
sudo versatiles server --port 80 --static "frontend.br.tar.gz" "osm.versatiles"

Versatiles is also going to be removed as it has already switched to using dynamic tiles from CyclOSM France.

Use Geojson.io to make lines (A feature to create lines in the frontend is in progress):
https://geojson.io/#new&map=16.33/35.801064/-78.706717
