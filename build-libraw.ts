import type { Plugin } from 'vite'

// libraw-wasm-nothread 1.6.0-nothread.1 ships Emscripten bindings with
// DYNAMIC_EXECUTION enabled. Keep the desktop CSP intact. Replace the two
// JIT factories with ordinary closures over the same Embind wire types.
// Recheck both signatures when updating the decoder, or use an upstream
// -sDYNAMIC_EXECUTION=0 build when available.
export function staticLibRawBindings(): Plugin {
  return {
    name: 'framecue-static-embind',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replaceAll('\\', '/').endsWith('/libraw-wasm-nothread/dist/libraw.js')) return
      const invoker = 'new Function(d,h)'
      const caller = 'new Function(Object.keys(u),c)(...Object.values(u))'
      if (
        !code.includes('function vn(e,r,t,n){var o=Pr(e),a=Cr(e),s=a&&!n&&!o;') ||
        !code.includes('In=(e,r,t)=>{var n=8,[o,...a]=zn(e,r)') ||
        !code.includes(invoker) ||
        !code.includes(caller)
      )
        this.error('Review LibRaw Embind signatures before updating the decoder.')
      return code
        .replace(
          invoker,
          `((...bindings) => {
        const convert = Object.fromEntries(d.map((key,i)=>[key,bindings[i]]))
        return function(...args){
          const cleanups = o ? [] : null
          const sp = s && convert.stackSave()
          const wired = [convert.fn]
          let result
          try {
            if(r) wired.push(convert.toClassParamWire(cleanups, this))
            for(let i=0;i<l;i++)wired.push(convert['toArg'+i+'Wire'](cleanups,args[i]))
            result=convert.invoker(...wired)
          }finally{
            if(s)convert.stackRestore(sp)
          }
          if(o)convert.runDestructors(cleanups)
          else{
            if(r)convert.thisWired_dtor?.(wired[1])
            for(let i=0;i<l;i++)convert['arg'+i+'Wired_dtor']?.(wired[1+Number(r)+i])
          }
          if(t)return convert.fromRetWire(result)
        }
      })`,
        )
        .replace(
          caller,
          `function(handle,name,destructors,args) {
        const params=l.map((read,i)=>read(args+i*n))
        const obj=t===3?null:u.toValue(handle)
        let result
        switch(t){
          case 0:result=obj(...params);break
          case 1:result=obj[He(name)](...params);break
          case 2:result=new obj(...params);break
          case 3:result=params.at(-1);break
        }
        if(!o.isVoid)return Wn(s,destructors,result)
      }`,
        )
    },
  }
}
