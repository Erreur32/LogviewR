# GitHub Actions Workflows

## Docker Build & Push

Le workflow `docker-publish.yml` construit l'image Docker et ne la publie sur GitHub Container Registry (ghcr.io) que sur un tag de version :
- Création d'un tag `v*.*.*` : build et publication sous le numéro de version seulement (refusé si la release existe déjà)
- Push sur la branche `main` (merge) : build uniquement, rien n'est publié
- Pull requests : build uniquement, rien n'est publié

Le workflow `docker-latest.yml` déplace ensuite `latest` vers cette image, à la publication de la release GitHub (agent signé) ; il vise toujours la version stable la plus haute.

### Authentification

Le workflow utilise le `GITHUB_TOKEN` automatique fourni par GitHub Actions. Ce token a automatiquement les permissions nécessaires grâce à la configuration `packages: write` dans les permissions du job.

### Image publiée

L'image est publiée sur : `ghcr.io/erreur32/logviewr`

Tags disponibles :
- `latest` : dernière release stable, même empreinte que son numéro de version
- `0.1.2` : version précise, sans le `v` du tag git

Le tag `main` n'est plus mis à jour : ne pas l'utiliser.

### Utilisation

Pour utiliser l'image dans docker-compose :

```yaml
services:
  logviewr:
    image: ghcr.io/erreur32/logviewr:latest
    # ou
    image: ghcr.io/erreur32/logviewr:0.1.2
```

### Authentification pour pull (si privé)

Si le package est privé, vous devrez vous authentifier :

```bash
echo $GITHUB_TOKEN | docker login ghcr.io -u USERNAME --password-stdin
```

Ou avec un Personal Access Token :

```bash
echo $PAT_TOKEN | docker login ghcr.io -u USERNAME --password-stdin
```
