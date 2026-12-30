/* =====================================================================
 * Meca — banco de frases
 * ---------------------------------------------------------------------
 * Tres tramos por dificultad. app.js elige el tramo según el nivel:
 *   faciles   → niveles 1 a 3   (2–3 palabras)
 *   medias    → niveles 4 a 7
 *   dificiles → nivel 8 en adelante
 * Solo letras y espacios: nada de signos de puntuación. Las tildes y la
 * diéresis pueden ir escritas (se aceptan con o sin ellas); la ñ, en
 * cambio, hay que teclearla como ñ.
 * ===================================================================== */
'use strict';

window.MecaFrases = {
  faciles: [
    'el sol brilla',
    'mi gato come',
    'la luna sale',
    'un pez nada',
    'me gusta jugar',
    'hola amigo',
    'el perro corre',
    'la casa azul',
    'una flor roja',
    'el tren pita',
    'mi mamá canta',
    'el pato nada',
    'la vaca come',
    'un barco grande',
    'el oso duerme',
    'mi papá ríe',
    'un globo rojo',
    'la rana salta',
  ],
  medias: [
    'el dragón vuela muy alto',
    'me gusta comer helado',
    'la pelota es redonda',
    'mi hermano salta mucho',
    'las estrellas brillan',
    'el cohete va a la luna',
    'el pingüino tiene frío',
    'hoy vamos al parque',
    'la tortuga va despacio',
    'el robot baila contento',
    'mi abuela hace bizcocho',
    'el conejo come zanahorias',
    'llueve y salen charcos',
    'el payaso hace reír',
    'la jirafa es muy alta',
    'el niño pinta un sol',
  ],
  dificiles: [
    'el pirata busca un tesoro en la isla',
    'los dinosaurios vivieron hace mucho tiempo',
    'mañana iremos a la playa con mis primos',
    'el mago saca un conejo de su sombrero',
    'en invierno hace frío y cae la nieve',
    'mi equipo marcó un gol en el último minuto',
    'la princesa monta un caballo blanco',
    'el astronauta flota dentro de la nave',
    'las abejas hacen miel en la colmena',
    'el volcán echa humo y lava caliente',
    'un caracol sube despacio por la pared',
    'el arcoíris tiene siete colores',
    'leer cuentos antes de dormir es genial',
    'el búho vigila el bosque por la noche',
    'los delfines saltan entre las olas',
    'la araña teje su tela en un rincón',
  ],
};
