#pragma once
// Draw dry, forked stems directly in a Windows cursor bitmap. The same seed
// and phase always produce the same pixels, including during crash recovery.
namespace prairie {
struct Point {
    double x,y;
    Point operator+(Point b)const{return {x+b.x,y+b.y};}
    Point operator-(Point b)const{return {x-b.x,y-b.y};}
    Point operator*(double k)const{return {x*k,y*k};}
};
Point unit(double a){return {cos(a),sin(a)};}
struct Stem {Point a,b;double radius;Color color;};
struct Plant {
    uint32_t seed=731245;
    vector<Stem> branches;
    double random(){seed=1664525u*seed+1013904223u;return (seed>>8)/16777216.;}
    double range(double lo,double hi){return lo+(hi-lo)*random();}
    // Slender tips turn outwards. Limit their reach to an irregular crown
    // rather than clipping them against a circular mask.
    void fork(Point p,double a,double span,double thickness,Color wood,int order){
        const double bend=range(-.72,.72);
        const int count=order==2?5:order==1?3:2;
        for(int j=0;j<count;j++){
            double u=double(j)/count;
            double heading=a+bend*u+range(-.27,.27);
            Point q=p+unit(heading)*(span/count*range(.79,1.18));
            double r=hypot(q.x,q.y);
            if(r>1.13)break;
            branches.push_back({p,q,thickness*(1-.55*u),wood.light(range(.94,1.06))});
            if(order&&j>0&&j<count){
                const double branch=heading+(j%2?1:-1)*range(.46,1.17);
                fork(q,branch,span*range(.27,.48),thickness*.66,wood,order-1);
            }
            p=q;
            if(r>1.02)break;
        }
    }
    explicit Plant(bool sparse){
        branches.reserve(680);
        const int arms=sparse?8:11;
        for(int i=0;i<arms;i++){
            const double a=tau*i/arms+range(-.13,.13);
            const auto root=Point{range(-.24,.14),range(-.03,.29)};
            const auto tip=unit(a)*range(.73,.98);
            const Point v=tip-root;
            const auto color=Color{118,72,31}.mix({232,183,104},range(.05,.97));
            fork(root,atan2(v.y,v.x),hypot(v.x,v.y),range(.025,.049),color,sparse?1:2);
        }
        // Independent broken arcs of dry runners wind around the seed mass.
        for(int j=0;j<(sparse?4:8);j++){
            const double a=tau*j/(sparse?4:8),r=range(.57,.90),s=range(.11,.20);
            Point p=unit(a)*r;
            auto straw=Color{147,87,38}.mix({242,193,118},random());
            for(int k=1;k<=7;k++){
                const auto q=unit(a+k*s)*(r+range(-.07,.07));
                branches.push_back({p,q,range(.009,.021),straw});
                if(k==2||k==5)fork(q,a+k*s+range(-1.,1.),range(.10,.24),.024,straw,0);
                p=q;
            }
        }
        // Finer, weathered stems thread through the open crown.
        if(!sparse)for(int j=0;j<6;j++){
            const double a=tau*j/6+.43;
            Point p=unit(a)*range(.54,.76);
            for(int k=1;k<=9;k++){
                const auto q=unit(a+.22*k)*(.47+.17*cos(.6*k+j)+range(-.08,.08));
                branches.push_back({p,q,range(.006,.014),{181,128,69}});
                if(k==3||k==7)fork(q,a+.22*k-.35,range(.21,.39),.017,{158,103,50},1);
                p=q;
            }
        }
        // The root knot is always on the exact click point.
        branches.push_back({{-.12,.08},{.10,-.065},.047,{122,71,27}});
    }
};
struct Brush {
    Pixels& pixels;int n;
    double scale;
    void stroke(Point p,Point q,double width,Color c,double opacity=1){
        const Point v=q-p;
        const double len=max(v.x*v.x+v.y*v.y,1e-10);
        const int L=max(0,int(floor((min(p.x,q.x)-width)*scale+n/2-1)));
        const int T=max(0,int(floor((min(p.y,q.y)-width)*scale+n/2-1)));
        const int R=min(n-1,int(ceil((max(p.x,q.x)+width)*scale+n/2+1)));
        const int B=min(n-1,int(ceil((max(p.y,q.y)+width)*scale+n/2+1)));
        for(int y=T;y<=B;y++)for(int x=L;x<=R;x++){
            Point w{(x-n/2)/scale-p.x,(y-n/2)/scale-p.y};
            const double h=clamp((w.x*v.x+w.y*v.y)/len,0.,1.);
            w=w-v*h;
            const double a=clamp(.5+(width-sqrt(w.x*w.x+w.y*w.y))*scale,0.,1.);
            auto& pixel=pixels[(n-1-y)*n+x];
            pixel=overlay(pixel,c,a*opacity);
        }
    }
};
void paint(Pixels& px,Role role,int n,int frame){
    Brush pen{px,n,n/32.};
    const double phase=double(frame)/frameCount(role,Theme::Tumbleweed);
    const double t=tau*phase;
    auto ball=badge(role);
    if(role==Dot)ball={0,0,9.65,0};
    if(role==Link)ball.r=5.05;
    if(role==Move)ball.r=3.9;
    if(role==Busy||role==Starting)ball.r=4.95;
    if(role==Help)ball.r=5.4;
    if(role==Text||role==Cross)ball.r=3.6;
    const double r=ball.r;
    static const Plant heavy(false),light(true);
    const Plant& plant=r<6?light:heavy;
    // Wind comes in gusts. The core stays on the hotspot even at maximum roll.
    const double angle=role==Link?.40*sin(t):role==Move?-t:role==Dot?t-.56*sin(t):t;
    const double ca=cos(angle),sa=sin(angle);
    const Point center{ball.x,ball.y};
    auto rotate=[&](Point p){
        const double u=p.x+.082*sin(2*angle)*p.y;
        return center+Point{u*ca-p.y*sa,(u*sa+p.y*ca)*.95}*r;
    };
    // A fine, warm edge preserves negative space on both dark and light backgrounds.
    const double fine=clamp(1./pen.scale,.06,1.);
    for(int pass=0;pass<3;pass++)for(const auto& twig:plant.branches){
        Point p=rotate(twig.a),q=rotate(twig.b);
        const double w=max(.058+.115*fine,twig.radius*r*.76);
        const auto wood=twig.color.light(1.-.19*(q.y-center.y)/r);
        if(pass==0){
            pen.stroke(p,q,w+.04+.47*fine,{255,241,212},.65);
        }else if(pass==1){
            pen.stroke(p,q,w+.025+.16*fine,{88,53,25},.97);
        }else{
            pen.stroke(p,q,w*.94,wood);
            if(n>=64&&w>.18){
                Point shine{-.04,-w*.37};
                pen.stroke(p+shine,q+shine,w*.31,wood.mix({255,225,152},.58),.84);
            }
        }
    }
    if(role==Dot||role==Link){
        // Loose straw and a few grains in a low lee-side eddy.
        for(int i=0;i<4;i++){
            const double u=fmod(phase+i*.27,1.);
            const double a=sin(u*tau/2);
            const Point p{center.x-r*(.34+.95*u),center.y+r*(.89+.14*sin(t+i)-.64*u*u)};
            const Point q=p+Point{-a*(i%2?.46:1.7),-.46*a};
            pen.stroke(p,q,.20+.37*fine,{255,238,194},.69*a);
            pen.stroke(p,q,.115+.24*fine,{148,88,33},.95*a);
        }
    }
}
} // namespace prairie
