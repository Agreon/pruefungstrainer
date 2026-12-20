# Prüfungstrainer

Multiple-Choice-Trainer mit Fragenkatalogen zur Physischen Geographie. Der
Lernfortschritt wird im Browser gespeichert, pro Website-Adresse und Browser
getrennt.

## Lokal starten

Mit Node.js starten. Die App benötigt keine npm-Pakete.

```sh
node server.mjs
```

Die App läuft unter [localhost:8090](http://127.0.0.1:8090). Mit `CATALOG_DIR`
kann der lokale Server alternativ einen eigenen Katalogordner laden.

## Fragenkataloge

Neue JSON-Kataloge kommen unter `catalogs/<semester>/<modul>/pruefungen/`.
Der lokale Server lädt sie beim nächsten Seitenaufruf. Für die statische Website
werden sie beim Build zusammengeführt. Katalogpfad und Frage-ID bilden zusammen
den Schlüssel für den Lernfortschritt und sollten stabil bleiben.

```json
{
  "category": "Fluviale Systeme",
  "description": "Grundbegriffe",
  "items": [
    {
      "id": "beispiel-001",
      "format": "single",
      "topic": "Erosion",
      "question": "Welcher Begriff bezeichnet die Ablagerung von Sediment?",
      "options": [
        {"id": "A", "text": "Sedimentation"},
        {"id": "B", "text": "Erosion"}
      ],
      "correctOptionIds": ["A"],
      "explanation": "Bei der Sedimentation lagern sich mitgeführte Partikel ab."
    }
  ]
}
```

`single`-Fragen haben eine richtige Antwort, `multiple` unterstützt mehrere
richtige Antworten. Die App mischt die Optionen bei `single`-Fragen und
behält bei `multiple` die Reihenfolge bei. Quellen können im Feld `source`
angegeben werden. Offene Fragen in `reviewItems` bleiben im Katalog zur
Überarbeitung verfügbar. Die Lernrunden verwenden `items`.

## Lernrunden

Die App verwendet sechs Leitner-Fächer. Eine beim ersten Versuch richtige
Frage rückt ein Fach vor. Falsche Antworten setzen die Frage in Fach 0
zurück. Die Lernrunde priorisiert zuletzt falsch beantwortete, neue und
danach fällige Fragen. Falsche Fragen können in derselben Runde bis zu
zweimal erneut erscheinen.

## Website veröffentlichen

`node build.mjs` erzeugt die statische Website in `dist/`. Der
[GitHub-Workflow](.github/workflows/build.yml) prüft den Build bei
Pull Requests und Änderungen an `main`.

Der Cloudflare Worker `lernen` bezieht Änderungen aus `main`. Cloudflare
Workers Builds verwendet `npx wrangler deploy` im Repository-Stamm. Die
[Wrangler-Konfiguration](wrangler.jsonc) führt den Build aus, veröffentlicht
`dist/` und bindet [lernen.agreon.de](https://lernen.agreon.de/) an den Worker.

## Lizenz

Der Code steht unter der [MIT-Lizenz](LICENSE). Die Fragenkataloge enthalten
Quellenhinweise zu den verwendeten Lernmaterialien.
