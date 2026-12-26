# MiVid 🎬

Tu videoteca de Plex con el diseño de [MiHOME](https://xurxomb.github.io/casa/): la tercera de la saga, junto a [MiFU](https://xurxomb.github.io/mifut/) y MiHOME.

**https://xurxomb.github.io/mivid/**

## Qué hace

- **Inicio**: filas de carteles hechas con tus gustos: «Seguir viendo» con acceso directo a Plex, «Para ti», lo recién añadido, «Porque has visto…», tus géneros, tu lista, 4K, estrenos, joyas y la selección de temporada de Plex. Tocar el título de una fila abre la lista entera, con filtros.
- **Descubrir**: buscador, portales (Netflix, HBO Max, Prime Video…), la cartelera de cines de España y EE. UU. (con lo que aún no está en tus bibliotecas), lo más popular en España, lo más guardado en Plex y AAA. Los filtros (género, nota, duración, años, biblioteca, vistas) se aplican a todas las filas a la vez. «Elige por mí» propone una de las que los cumplen.
- **Vistas**: todas las películas que has visto, con buscador, géneros y orden. Se marcan con el ✓ del cartel o desde la ficha; se apunta en Plex (en todas las copias) y, si Plex no deja, se recuerda en el dispositivo.
- **Mi lista**: tu lista «Para ver» de Plex, y cuáles aún no están en tus bibliotecas.
- **Ficha**: sinopsis, nota de IMDb, reparto, dirección, en qué bibliotecas está (p. ej. General y 4K), parecidas, «Ver en Plex», marcar como vista y «No me interesa» (deja de salir en las recomendaciones).
- **Buscador** en todos los servidores a la vez.

## Cómo funciona

- Es una web estática (GitHub Pages). Inicias sesión con el flujo oficial de Plex; el token se guarda **solo en tu navegador** y únicamente se envía a Plex.
- Usa todos los servidores a los que tienes acceso, propios y compartidos, y todas sus bibliotecas de películas y series (la de grabaciones del DVR se oculta).
- **Nada del catálogo se sube a GitHub**: va directo de Plex a tu dispositivo. Las últimas listas y los carteles se guardan ahí para que la app abra al momento, y se borran al desconectar Plex.
- «Marcar como vista» cambia tu estado en Plex; «No me interesa» se guarda solo en este dispositivo.
