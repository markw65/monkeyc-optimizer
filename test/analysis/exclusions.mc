// @product fr235 not235
// @product fr245 not245
// @product fr255 not255
// @product fr265 not265

import Toybox.Lang;
import Toybox.Application;

const Flag = false;
module Options {
    (:not235)
    const Flag = true;
}

const N = 0;

class Base {
    const N = 1;
}

(:not235,:not245)
class Mid extends Base {
    const N = 2;
}

(:not255,:not265)
class Mid extends Base {
    const N = 3;
}

class Top extends Mid {
    (:not245,:not265)
    const N = 4;
}

function foo() as Boolean {
    if (Options.Flag == true) {
        return true;
    } else {
        // @expect "Expected $.foo to return Boolean"
        return 42;
    }
}

function bar() as Boolean {
    var x = new Top();
    if (x.N == 4) {
        return true;
    } else {
        // @expect "Expected $.bar to return Boolean"
        return 42;
    }
}
