# המתכונים של טופי

    npm install
    npm run dev      # http://localhost:4321
    npm run build    # static output in dist/

Add a recipe: create a YAML file in `src/data/recipes/`. Each step has `do`
(the instruction) and optionally `add` (ingredients that join at that step).
Tags: `tags: [מרק, קטניות]`. They appear on the main page automatically.
Photo: save it in `src/images/` and add `image: ../../images/name.jpg` to the recipe.
To make an amount scale, write it as `{qty: 2, many: "{n} כוסות סולת", one: "כוס סולת"}`.
