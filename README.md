# MiVid 🎬

Tu videoteca de Plex con el diseño de [MiHOME](https://xurxomb.github.io/casa/): la tercera de la saga, junto a [MiFU](https://xurxomb.github.io/mifut/) y MiHOME.

**https://xurxomb.github.io/mivid/**

## Qué hace

- **Qué ver**: buscador, «Seguir viendo» con acceso directo a Plex y una sola lista de carteles con filtros: lista (para ti, estrenos, joyas, lo más popular en España y EE. UU., lo más visto en cada plataforma, AAA o todo el catálogo), tiempo, género, nota, años, orden, biblioteca y vistas o sin ver. «Elige por mí» propone una de las que cumplen los filtros.
- **Vistas**: todas las películas que has visto, con buscador, géneros y orden. Se marcan con el ✓ del cartel o desde la ficha; se apunta en Plex (en todas las copias) y, si Plex no deja, se recuerda en el dispositivo.
- **Mi lista**: tu lista «Para ver» de Plex, y cuáles aún no están en tus bibliotecas.
- **Ficha**: sinopsis, nota de IMDb, reparto, dirección, en qué bibliotecas está (p. ej. General y 4K), parecidas, «Ver en Plex», marcar como vista y «No me interesa» (deja de salir en las recomendaciones).
- **Buscador** en todos los servidores a la vez.

## Cómo funciona

- Es una web estática (GitHub Pages). Inicias sesión con el flujo oficial de Plex; el token se guarda **solo en tu navegador** y únicamente se envía a Plex.
- Usa todos los servidores a los que tienes acceso, propios y compartidos, y todas sus bibliotecas de películas y series (la de grabaciones del DVR se oculta).
- **Nada del catálogo se sube a GitHub**: va directo de Plex a tu dispositivo. Las últimas listas y los carteles se guardan ahí para que la app abra al momento, y se borran al desconectar Plex.
- «Marcar como vista» cambia tu estado en Plex; «No me interesa» se guarda solo en este dispositivo.
