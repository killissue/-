// Source of the stylized lever's geometry and sign of the gravitational moments.
// Normalized story lanes are authored timing, not a rigid-body solver.
export const LEVER={leftMass:1,rightMass:1.4,rightArm:205,leftArm:365,maxDistance:330,pivotX:640,pivotY:238,angle:0.42,ground:570} as const;
export const weightDistance=(p:number)=>p*LEVER.maxDistance;
export const torqueDifference=(p:number)=>LEVER.leftMass*weightDistance(p)-LEVER.rightMass*LEVER.rightArm;
export const beamAngle=(opening:number)=>LEVER.angle*(1-2*opening);
export const tip=(opening:number)=>({x:LEVER.pivotX+LEVER.rightArm*Math.cos(beamAngle(opening)),y:LEVER.pivotY+LEVER.rightArm*Math.sin(beamAngle(opening))});
export const gateBottom=(opening:number)=>LEVER.ground+tip(opening).y-tip(0).y;
