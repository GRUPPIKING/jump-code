package at.jumpingerrr.jumpcode;

import android.graphics.Color;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Shows the window color (light or dark) until the page is there, instead of a white flash.
        if (getBridge() != null) getBridge().getWebView().setBackgroundColor(Color.TRANSPARENT);
    }
}
