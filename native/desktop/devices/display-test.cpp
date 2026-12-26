// Pure response-policy checks. Never invoke WMI or change monitor settings.
#include <windows.h>
#include <oleauto.h>
#include <wrl/client.h>
#include <winrt/base.h>
#include <vector>
#include <cstdio>
#ifdef GetObject
#undef GetObject
#endif
using Microsoft::WRL::ComPtr;
using winrt::check_hresult;
#include "display.hpp"

#define verify(test) do { if(!(test)){ std::fprintf(stderr,"display test failed at line %d\n",__LINE__);return 1; } }while(0)

int main(){
    display::Value value;
    auto settle=[&](std::vector<int> samples){
        size_t i=0;
        return display::confirmed(46,value,[&](){return samples.at((std::min)(i++,samples.size()-1));},
            [](DWORD){return true;});
    };
    verify(settle({-1,20,20,46})); // Missing method reply, delayed success.
    verify(!settle({-1}));verify(!settle({20}));
    value.vt=VT_BOOL;value.boolVal=VARIANT_FALSE;
    verify(settle({20,46}));verify(!settle({-1}));verify(!settle({20}));
    value.boolVal=VARIANT_TRUE;
    verify(settle({46}));verify(settle({-1}));verify(!settle({20,20,20}));
    value.vt=VT_I4;value.lVal=0;verify(settle({-1}));verify(!settle({42}));
    value.vt=VT_UI4;value.ulVal=0;verify(settle({-1}));verify(!settle({42}));
    value.ulVal=1;verify(!settle({-1}));verify(!settle({42}));
    value.vt=VT_UI1;value.bVal=100;verify(display::level(value)==100);
    value.bVal=0;verify(display::level(value)==0);
    value.bVal=101;verify(display::level(value)==-1);
    value.vt=VT_I4;value.lVal=-1;verify(display::level(value)==-1);
    std::puts("Boolean, empty, unsigned/signed and delayed brightness replies passed");
}
