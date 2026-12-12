import Toybox.Lang;

class C {
    private var x as Number?;

    function f() as Void {
        if (x != null) {
            for (var i = 0; i < 1; i++) {
                g(x); // Argument 1 to $.C.g expected to be Number but got Null or Number
            }

            x = null;
        }
    }

    function g(y as Number) as Void {}
}
