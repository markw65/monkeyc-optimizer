import Toybox.Lang;
import Toybox.System;
import Toybox.Test;

/*
(:fr235)
module X {
    class C {
    }
    function foo() as C {
        return testReturns();
    }
    function bar(c as C) as Void {}
}

(:notFr235)
module X {
    class C {
    }
    function foo() as C {
        return testReturns();
    }
    function bar(c as C) as Void {}
}

module X {
    function testReturns() as C {
        return new C();
    }

    function testCalls() as Void {
        bar(new C());
    }
}
*/

function bar() as Void {
    foo(1, 1);
}

function foo(a as Number, b as Number) as Void {}
