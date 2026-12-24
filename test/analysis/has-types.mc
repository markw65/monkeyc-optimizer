// @product fr235 not235
// @product fr955 not955

import Toybox.Lang;
import Toybox.Activity;
import Toybox.System;

class C {
    function unusualName() as Void {}
}

class D extends C {
    function strangeName() as Void {}
}

function fA(a as Array) as Void {}

function fN(n as Number) as Void {}

function fC(c as C) as Void {}
function fD(d as D) as Void {}

function f(x as Number or Array or C) {
    if (x has :toString) {
        System.println("Yes");
    }
    if (x has :strangeName) {
        fD(x);
    }
    if (x has :noSuchName) {
        fN(x);
    }
    if (x has :addLap) {
        fN(x);
    }
    if (x has :toLong) {
        fN(x);
    } else if (x has :unusualName) {
        fC(x);
    } else {
        fA(x);
    }

    if (x has :unusualName || x has :toLong) {
        // @expect /got Number or C$/
        fC(x);
    } else {
        // @expect /got Array$/
        fN(x);
    }
    if (x has :unusualName) {
        // @expect /got C$/
        fN(x);
    } else {
        // @expect /got Number or Array$/
        fN(x);
    }
}

const FIT_GENERIC = 0;

function reproPick() as Number {
    return Activity has :SPORT_GENERIC ? Activity.SPORT_GENERIC : FIT_GENERIC;
}

function deadCode() as Void {
    if (!(Lang.Array has :size)) {
        return;
    }
    // There was a bug where this would be marked unreachable, and no
    // error would be emitted.

    // @expect "Undefined symbol NotAFunction"
    NotAFunction("All good");
}

function deadCode2() as Void {
    if ((Lang.Array has :size == false) == true) {
        return;
    }
    // There was a bug where this would be marked unreachable, and no
    // error would be emitted.

    // @expect "Undefined symbol NotAFunction"
    NotAFunction("All good");
}
