🇬🇧 [English version](LOG_ANALYTICS.md)

# Page LogAnalytics : architecture

## Vue d'ensemble

Ce document décrit l'architecture et le flux de données de la page **LogAnalytics**, un tableau de bord d'analyse de logs plein écran pour les logs d'accès de Nginx Proxy Manager, Apache et Nginx.

## Objectif

- Fournir une page dédiée aux statistiques graphiques des logs (KPI, chronologie, panneaux de classement)
- Accessible via le bouton « Stats Logs » du pied de page (icône seule, à côté du bouton « LogviewR » du tableau de bord)
- Périmètre réglable par plugin (NPM par défaut, extensible à Nginx et Apache)
- Aucune dépendance externe ; React natif + agrégation côté serveur

## Composants

### Frontend

| Fichier | Rôle |
|------|------|
| `src/pages/LogAnalyticsPage.tsx` | Page principale : cartes KPI, histogramme chronologique, panneaux de classement (URL, IP, statuts, UA, referers) |
| `src/types/analytics.ts` | Types TypeScript pour la vue d'ensemble, les séries temporelles et les éléments de classement |
| `src/components/layout/Footer.tsx` | Bouton « Stats Logs » (icône seule, à côté du bouton « LogviewR » du tableau de bord) |
| `src/App.tsx` | Routage pour `currentPage === 'log-analytics'` |
| `src/components/layout/Header.tsx` | Icônes des plugins et titre du document pour la page LogAnalytics |

### Backend

| Fichier | Rôle |
|------|------|
| `server/services/logAnalyticsService.ts` | Logique d'agrégation : collecte des logs d'accès analysés, calcul de la vue d'ensemble, des séries temporelles et des classements |
| `server/routes/log-viewer.ts` | Route `GET /api/log-viewer/analytics` |

## Flux de données

```
Footer button (Stats Logs)
    → setCurrentPage('log-analytics')
    → App.tsx renders LogAnalyticsPage
    → Page fetches GET /api/log-viewer/analytics?pluginId=&from=&to=&bucket=&topLimit=&fileScope=&includeCompressed=&force=
    → logAnalyticsService.getAllAnalytics()
        → collectParsedEntries() for each plugin (npm, nginx, apache)
        → logParserService.parseLogFile() per access log file
        → computeOverview(), computeTimeseries(), computeTop()
    → Response: { overview, timeseries: { buckets }, top: { urls, ips, status, ua, referrer } }
    → Page renders KPI, MiniBarChart, TopPanel components
```

## API

### GET /api/log-viewer/analytics

**Paramètres de requête :**

| Paramètre | Type | Description |
|-------|------|-------------|
| `pluginId` | string | Facultatif. Filtre par plugin : `npm`, `nginx`, `apache`. Omis ou `all` pour tous les plugins. |
| `from` | date ISO | Facultatif. Début de la fenêtre temporelle. |
| `to` | date ISO | Facultatif. Fin de la fenêtre temporelle. |
| `bucket` | `minute` \| `hour` \| `day` | Facultatif. Taille des intervalles de la série temporelle. Par défaut : `hour`. |
| `topLimit` | number | Facultatif. Nombre maximal d'éléments par classement. Par défaut : 10, maximum : 50. |
| `fileScope` | `latest` \| `all` | Facultatif. `latest` ne lit que le fichier le plus récent de chaque plugin, `all` tous les fichiers de log d'accès. Par défaut : `all`. |
| `includeCompressed` | `true` \| `1` | Facultatif. Lit aussi les fichiers archivés `.gz`/`.bz2`/`.xz`, si le plugin a `readCompressed` activé. Par défaut : non. |
| `force` | `true` \| `1` | Facultatif. Ignore le cache des résultats et relance le calcul (utilisé par le bouton de rafraîchissement). Par défaut : non. |

**Réponse :**

```json
{
  "success": true,
  "result": {
    "overview": {
      "totalRequests": 1234,
      "uniqueIps": 42,
      "status4xx": 10,
      "status5xx": 2,
      "totalBytes": 5678901,
      "filesAnalyzed": 5
    },
    "timeseries": {
      "buckets": [
        { "label": "2026-02-13T10", "count": 120 },
        { "label": "2026-02-13T11", "count": 95 }
      ]
    },
    "top": {
      "urls": [{ "key": "/api/test", "count": 50, "percent": 4 }],
      "ips": [{ "key": "192.168.1.1", "count": 30, "percent": 2 }],
      "status": [{ "key": "200", "count": 1100, "percent": 89 }],
      "ua": [...],
      "referrer": [...]
    }
  }
}
```

### Autres points d'accès d'analyse

| Point d'accès | Rôle |
|---|---|
| `GET /api/log-viewer/analytics/progress` | Progression de l'analyse fichier par fichier pendant le calcul de `/analytics` (barre de progression en direct). Renvoie `{ files: [], phase: 'idle' }` quand rien ne tourne. |
| `GET /api/log-viewer/analytics/calendar` | Données de la carte de chaleur calendrier, par jour de la semaine et heure x jour. Requête : `pluginId?`, `windowDays?` (365 par défaut), `force?`. Depuis la v0.18.8, lit d'abord le cumul quotidien : seuls les jours absents sont lus dans les fichiers bruts (une seule fois : les jours passés trouvés ainsi y sont enregistrés), et `force=true` relit aussi aujourd'hui. La réponse ajoute `sources` (`rollupDays`, `rawDays`) et `visitorsApproximate` (visiteurs additionnés entre plugins les jours lus dans le cumul). |
| `GET /api/log-viewer/analytics/rollup` | Analyse depuis la base d'abord, à partir de `log_daily_stats` (voir ci-dessous). Requête : `pluginId?`, `from?`/`to?` (dates ISO, 30 derniers jours par défaut, 400 jours maximum), `live?` (réanalyse aujourd'hui), `topLimit?` (20 par défaut, 50 maximum). |

## Cumul quotidien (`log_daily_stats`)

`server/services/logAnalyticsRollupService.ts` écrit une ligne par plugin et par jour : nombre de requêtes, IP uniques, octets, groupes de codes de statut, et le top 20 des URL, IP, referers et user agents. Il tourne toutes les 15 minutes et recalcule aujourd'hui et hier (hier absorbe les lignes écrites autour de minuit) ; les jours plus anciens ne sont jamais réécrits. Depuis la v0.18.8, chaque ligne garde aussi les requêtes par heure UTC (`hour_counts`, 24 nombres ; NULL = écrite avant la v0.18.8, `[]` = ses logs bruts avaient disparu), et le calendrier enregistre les jours passés qu'il a dû lire dans les fichiers bruts (une ligne plus ancienne ne reçoit que ses comptes horaires, ses totaux ne sont jamais écrasés). Les statistiques à long terme ne dépendent donc plus de la présence sur le disque des fichiers de logs ayant subi une rotation.

`server/services/logAnalyticsHybridService.ts` sert `/analytics/rollup` : les jours couverts par le cumul sont lus depuis la base de données, les jours plus anciens se rabattent sur une analyse des logs bruts, et `live=true` réanalyse aujourd'hui. Il ne couvre que ce que le cumul stocke (KPI de la vue d'ensemble, un intervalle par jour, les 4 classements). Les widgets qui ont besoin du détail ligne par ligne (méthodes et codes par domaine, bots, temps de réponse) utilisent toujours `/analytics`, qui analyse les fichiers bruts.

## Limites de performance

- **MAX_FILES_TOTAL** : 500 fichiers par analyse (`server/services/logAnalyticsService.ts`), répartis équitablement entre les plugins sélectionnés, le fichier le plus récent de chaque site d'abord. La mémoire est bornée par `server/services/scanLimits.ts`, quel que soit le nombre de fichiers. Quand des fichiers sont laissés de côté, le résultat est marqué partiel
- Seuls les logs d'accès **non compressés** sont traités (`.gz` exclus sauf si `readCompressed` est activé)
- Plugins pris en charge : **npm**, **nginx**, **apache** (les logs du système hôte sont au format syslog, pas au format des logs d'accès HTTP)

## i18n

Espace de noms : `logAnalytics` (fr.json, en.json)

Clés : `title`, `subtitle`, `back`, `refresh`, `loading`, `loadError`, `noData`, `allPlugins`, `totalRequests`, `uniqueVisitors`, `status4xx`, `status5xx`, `totalBytes`, `filesAnalyzed`, `requestsOverTime`, `requests`, `topUrls`, `topIps`, `topStatus`, `topUserAgents`, `topReferrers`

Infobulle du pied de page : `footer.logAnalyticsTooltip`
