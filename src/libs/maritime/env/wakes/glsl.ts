// The same single-wake models in GLSL, for drawing the wake field (render's wake view): the view evaluates the
// farm's wakes per pixel with the thrust and inflow the solver found, so what is drawn is what the turbines feel.
// Uniforms the caller provides: uT[n] (x, z drawn; thrust; inflow as a fraction of the free stream), uN, uFlow (unit,
// where the wind goes), uScale (real m per drawn m), uD (rotor, m), uTI (ambient turbulence). Plain text: no three.
import { MODELS, type WakeModel } from './models';

export function wakeGLSL(model: WakeModel = 'turbogauss', maxT = 48): string {
  const P = MODELS.turbogauss;

  return /* glsl */ `
uniform vec4 uT[${maxT}];
uniform int uN;
uniform vec2 uFlow;
uniform float uScale, uD, uTI;
float wkBeta( float ct ) { return 0.5 * ( 1.0 + sqrt( 1.0 - ct ) ) / sqrt( 1.0 - ct ); }
float wkGaussC( float ct, float s ) {
  float q = ct / ( 8.0 * ( s / uD ) * ( s / uD ) );
  float cap = 1.0 - sqrt( 1.0 - ct );
  return q >= 1.0 ? cap : min( 1.0 - sqrt( 1.0 - q ), cap );
}
float wkF( float v ) { return sqrt( v * v + 1.0 ) - log( ( sqrt( v * v + 1.0 ) + 1.0 ) / v ); }
// width (sigma, m) and centreline deficit of one wake at x m downwind
vec2 wkShape( float x, float ct ) {
  ct = clamp( ct, 0.0, 0.999 );
  float s;
  ${
    model === 'gauss'
      ? `s = ( ( 0.3837 * uTI + 0.003678 ) * x / uD + 0.2 * sqrt( wkBeta( ct ) ) ) * uD;`
      : `
  float I0 = max( uTI, 1e-3 ), a = ${P.c1.toFixed(3)} * I0, b = ${P.c2.toFixed(3)} * I0 / sqrt( ct );
  s = 0.2 * sqrt( wkBeta( ct ) ) * uD + ( ${P.A.toFixed(3)} * I0 * uD / b ) * ( wkF( a + b * x / uD ) - wkF( a ) );`
  }
  return vec2( s, wkGaussC( ct, s ) );
}
// the farm's deficit (fraction of the free stream) at a drawn point, wakes combined as the root sum of squares
float wakeDeficit( vec2 p ) {
  float sum2 = 0.0;
  for ( int i = 0; i < ${maxT}; i ++ ) {
    if ( i >= uN ) break;
    vec4 t = uT[ i ];
    if ( t.z <= 0.0 ) continue;
    vec2 d = p - t.xy;
    float x = dot( d, uFlow ) * uScale;
    if ( x <= 1.0 ) continue;
    float y = ( d.x * uFlow.y - d.y * uFlow.x ) * uScale;
    vec2 sh = wkShape( x, t.z );
    float dl = sh.y * t.w * exp( -y * y / ( 2.0 * sh.x * sh.x ) );
    sum2 += dl * dl;
  }
  return sqrt( sum2 );
}
`;
}
